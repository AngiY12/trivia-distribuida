import { randomUUID } from 'node:crypto';
import { Quiz } from '../../domain/quiz/Quiz';
import type { DomainEvent, EventType } from '../../domain/events/DomainEvent';
import type {
  QuizCreatedPayload,
  SessionCreatedPayload,
} from '../../domain/events/DomainEvent';
import type { EventStore } from '../ports/EventStore';
import type { PeerTransport, PeerState } from '../ports/PeerTransport';
import type { RealtimePublisher } from '../ports/RealtimePublisher';
import type { ClusterRolePort } from '../ports/ClusterRolePort';
import type { QuizRepository } from '../ports/QuizRepository';
import type { Clock } from '../ports/Clock';
import type { Logger } from '../ports/Logger';
import type { SessionProjectionService } from '../services/SessionProjectionService';
import { NotLeaderError } from '../errors';

function commonPrefixLength(a: DomainEvent[], b: DomainEvent[]): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  for (; i < max; i += 1) {
    if (a[i].seq !== b[i].seq || a[i].eventId !== b[i].eventId) break;
  }
  return i;
}

export interface AppendOptions {
  eventId?: string;
}

/**
 * Caso de uso central de consenso/replicación.
 *
 * - Solo el líder puede asignar secuencias y aceptar escrituras.
 * - El líder replica asíncronamente hacia el pasivo con reintentos.
 * - El seguidor aplica eventos contiguos y se re-sincroniza si detecta gaps.
 * - En caso de split-brain, el log del líder con mayor término es autoritativo;
 *   los eventos divergentes del seguidor se re-secuencian vía /p2p/merge.
 */
export class ConsensusReplicationUseCase {
  private peerAckSeq = 0;
  private replicating = false;
  private lastSyncAt = 0;

  constructor(
    private readonly nodeId: string,
    private readonly store: EventStore,
    private readonly peer: PeerTransport,
    private readonly publisher: RealtimePublisher,
    private readonly cluster: ClusterRolePort,
    private readonly projection: SessionProjectionService,
    private readonly quizzes: QuizRepository,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  append(
    type: EventType,
    payload: Record<string, unknown>,
    sessionId: string | null,
    options: AppendOptions = {},
  ): DomainEvent {
    if (!this.cluster.isLeader()) {
      throw new NotLeaderError('El nodo es pasivo; redirija la escritura al nodo activo', {
        nodeId: this.cluster.nodeId(),
        term: this.cluster.term(),
      });
    }

    const event: DomainEvent = {
      eventId: options.eventId ?? randomUUID(),
      seq: this.store.lastSeq() + 1,
      type,
      sessionId,
      payload,
      timestamp: this.clock.now(),
      origin: this.nodeId,
    };

    this.store.append(event);
    this.applyToReadModels(event);
    this.publisher.publish(event);
    void this.replicatePending();
    return event;
  }

  applyRemote(events: DomainEvent[]): number {
    const ordered = [...events].sort((a, b) => a.seq - b.seq);
    for (const event of ordered) {
      if (this.store.hasEvent(event.eventId)) continue;
      if (event.seq <= this.store.lastSeq()) continue;
      if (event.seq !== this.store.lastSeq() + 1) {
        this.logger.warn('Gap de secuencia en replicación; se requiere re-sync', {
          expected: this.store.lastSeq() + 1,
          received: event.seq,
        });
        break;
      }
      this.store.append(event);
      this.applyToReadModels(event);
      this.publisher.publish(event);
    }
    return this.store.lastSeq();
  }

  mergeIncoming(events: DomainEvent[]): { accepted: number; lastSeq: number } {
    if (!this.cluster.isLeader()) {
      throw new NotLeaderError('Solo el líder puede re-secuenciar eventos');
    }
    let accepted = 0;
    for (const incoming of events) {
      if (this.store.hasEvent(incoming.eventId)) continue;
      const event: DomainEvent = {
        ...incoming,
        seq: this.store.lastSeq() + 1,
        origin: incoming.origin || this.nodeId,
      };
      this.store.append(event);
      this.applyToReadModels(event);
      this.publisher.publish(event);
      accepted += 1;
    }
    if (accepted > 0) void this.replicatePending();
    return { accepted, lastSeq: this.store.lastSeq() };
  }

  async replicatePending(): Promise<void> {
    if (!this.cluster.isLeader() || this.replicating) return;
    this.replicating = true;
    try {
      while (this.cluster.isLeader() && this.peerAckSeq < this.store.lastSeq()) {
        const pending = this.store.getSince(this.peerAckSeq);
        if (pending.length === 0) break;
        const { ackSeq } = await this.peer.sendEvents(pending);
        const clamped = Math.min(ackSeq, this.store.lastSeq());
        if (clamped <= this.peerAckSeq) break;
        this.peerAckSeq = clamped;
      }
    } catch (error) {
      this.logger.warn('Replicación P2P falló; se reintentará en el siguiente heartbeat', {
        error: String(error),
      });
    } finally {
      this.replicating = false;
    }
  }

  onPeerState(peer: PeerState): void {
    if (this.cluster.isLeader()) {
      this.peerAckSeq = Math.max(
        this.peerAckSeq,
        Math.min(peer.lastSeq, this.store.lastSeq()),
      );
    }
  }

  /**
   * Reconciliación como seguidor. Preserva escrituras divergentes
   * re-secuenciándolas en el líder y luego adopta el log autoritativo.
   */
  async syncWithPeer(): Promise<void> {
    if (this.cluster.isLeader()) return;
    const now = this.clock.now();
    if (now - this.lastSyncAt < 1500) return;
    this.lastSyncAt = now;

    try {
      const peerState = await this.peer.fetchPeerState();
      if (peerState.role !== 'active') return;

      const local = this.store.all();
      const remote = await this.peer.fetchAllEvents();
      const common = commonPrefixLength(local, remote);
      const divergent = local.slice(common);

      // Camino rápido: logs idénticos, no se reescribe la base de datos.
      if (divergent.length === 0 && local.length === remote.length) {
        this.peerAckSeq = this.store.lastSeq();
        return;
      }

      if (divergent.length > 0) {
        await this.peer.mergeEvents(divergent);
      }

      const authoritative = await this.peer.fetchAllEvents();
      this.store.replaceAll(authoritative);
      this.rebuildReadModels(authoritative);
      this.peerAckSeq = this.store.lastSeq();
      this.logger.info('Sincronización P2P completada', {
        events: authoritative.length,
        mergedDivergent: divergent.length,
      });
    } catch (error) {
      this.logger.warn('No se pudo sincronizar con el líder', { error: String(error) });
    }
  }

  getPeerAckSeq(): number {
    return this.peerAckSeq;
  }

  resetPeerAck(seq: number): void {
    this.peerAckSeq = seq;
  }

  private applyToReadModels(event: DomainEvent): void {
    if (event.type === 'QUIZ_CREATED') {
      const payload = event.payload as unknown as QuizCreatedPayload;
      this.quizzes.save(Quiz.fromJSON(payload.quiz));
    } else if (event.type === 'SESSION_CREATED') {
      const payload = event.payload as unknown as SessionCreatedPayload;
      this.quizzes.save(Quiz.fromJSON(payload.quiz));
    }
    this.projection.apply(event);
  }

  private rebuildReadModels(events: DomainEvent[]): void {
    for (const event of events) {
      if (event.type === 'QUIZ_CREATED') {
        const payload = event.payload as unknown as QuizCreatedPayload;
        this.quizzes.save(Quiz.fromJSON(payload.quiz));
      } else if (event.type === 'SESSION_CREATED') {
        const payload = event.payload as unknown as SessionCreatedPayload;
        this.quizzes.save(Quiz.fromJSON(payload.quiz));
      }
    }
    this.projection.rebuild();
  }
}
