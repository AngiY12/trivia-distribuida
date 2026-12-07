import { randomUUID } from 'node:crypto';
import type { DomainEventDto, EventTypeDto } from '../../../shared/messages';
import type { Clock } from '../../../shared/clock/Clock';
import type { Logger } from '../../../shared/logging/Logger';
import { NotLeaderError } from '../../../shared/errors';
import type { ClusterRolePort } from '../domain/ClusterRolePort';
import type { PeerTransport } from '../domain/PeerTransport';
import type { SyncEventPublisher } from '../domain/SyncEventPublisher';
import type { SyncEventStore } from '../domain/SyncEventStore';

export interface AppendOptions {
  eventId?: string;
}

function commonPrefixLength(a: DomainEventDto[], b: DomainEventDto[]): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  for (; i < max; i += 1) {
    if (a[i].seq !== b[i].seq || a[i].eventId !== b[i].eventId) break;
  }
  return i;
}

/**
 * Núcleo de consenso/replicación de sync-service.
 * Es el único lugar que asigna secuencias y escribe el event log.
 */
export class ConsensusReplicationService {
  private peerAckSeq = 0;
  private replicating = false;
  private lastSyncAt = 0;

  constructor(
    private readonly nodeId: string,
    private readonly store: SyncEventStore,
    private readonly peer: PeerTransport,
    private readonly publisher: SyncEventPublisher,
    private readonly cluster: ClusterRolePort,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async append(
    type: EventTypeDto,
    payload: Record<string, unknown>,
    sessionId: string | null,
    options: AppendOptions = {},
  ): Promise<DomainEventDto> {
    if (!this.cluster.isLeader()) {
      throw new NotLeaderError('El nodo es pasivo; redirija la escritura al nodo activo', {
        nodeId: this.cluster.nodeId(),
        term: this.cluster.term(),
      });
    }

    if (options.eventId) {
      const existing = this.store.getByEventId(options.eventId);
      if (existing) return existing;
    }

    const event: DomainEventDto = {
      eventId: options.eventId ?? randomUUID(),
      seq: this.store.lastSeq() + 1,
      type,
      sessionId,
      payload,
      timestamp: this.clock.now(),
      origin: this.nodeId,
    };

    this.store.append(event);
    await this.publisher.publish(event);
    return event;
  }

  async applyRemote(events: DomainEventDto[]): Promise<number> {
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
      await this.publisher.publish(event);
    }
    return this.store.lastSeq();
  }

  async mergeIncoming(
    events: DomainEventDto[],
  ): Promise<{ accepted: number; lastSeq: number }> {
    if (!this.cluster.isLeader()) {
      throw new NotLeaderError('Solo el líder puede re-secuenciar eventos');
    }
    let accepted = 0;
    for (const incoming of events) {
      if (this.store.hasEvent(incoming.eventId)) continue;
      const event: DomainEventDto = {
        ...incoming,
        seq: this.store.lastSeq() + 1,
        origin: incoming.origin || this.nodeId,
      };
      this.store.append(event);
      await this.publisher.publish(event);
      accepted += 1;
    }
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

  onPeerState(peer: { lastSeq: number }): void {
    if (this.cluster.isLeader()) {
      this.peerAckSeq = Math.max(
        this.peerAckSeq,
        Math.min(peer.lastSeq, this.store.lastSeq()),
      );
    }
  }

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

      if (divergent.length === 0 && local.length === remote.length) {
        this.peerAckSeq = this.store.lastSeq();
        return;
      }

      if (divergent.length > 0) {
        await this.peer.mergeEvents(divergent);
      }

      const authoritative = await this.peer.fetchAllEvents();
      this.store.replaceAll(authoritative);
      await this.publisher.reset(authoritative, this.store.lastSeq());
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
}
