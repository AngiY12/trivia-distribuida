import type {
  DomainEventDto,
  PeerStateDto,
  SyncAppendRequest,
  SyncAppendResponse,
  SyncEventsAllResponse,
  SyncEventsSinceRequest,
  SyncEventsSinceResponse,
  SyncHasEventRequest,
  SyncHasEventResponse,
  SyncLastSeqResponse,
  SyncStateResponse,
} from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import type { Logger } from '../../../shared/logging/Logger';
import type { ConsensusReplicationService } from './ConsensusReplicationService';
import type { ClusterRolePort } from '../domain/ClusterRolePort';
import type { SyncEventStore } from '../domain/SyncEventStore';

/**
 * Límite público de sync-service. Expone operaciones locales al wiring
 * (P2P/heartbeat) y registra los handlers Request/Reply de la cola.
 */
export class SyncService {
  constructor(
    private readonly consensus: ConsensusReplicationService,
    private readonly store: SyncEventStore,
    private readonly cluster: ClusterRolePort,
    private readonly queue: MessageQueue,
    private readonly logger: Logger,
  ) {}

  registerHandlers(): void {
    this.queue.handle<SyncAppendRequest, SyncAppendResponse>(
      QUEUE_TOPICS.syncAppend,
      async (request) => {
        const event = await this.consensus.append(
          request.type,
          request.payload,
          request.sessionId,
          { eventId: request.eventId },
        );
        return { event };
      },
    );

    this.queue.handle<SyncEventsSinceRequest, SyncEventsSinceResponse>(
      QUEUE_TOPICS.syncEventsSince,
      (request) => {
        const events = this.store
          .getSince(Math.max(0, request.seq))
          .filter(
            (event) => !request.sessionId || event.sessionId === request.sessionId,
          );
        return { events, lastSeq: this.store.lastSeq() };
      },
    );

    this.queue.handle<Record<string, never>, SyncEventsAllResponse>(
      QUEUE_TOPICS.syncEventsAll,
      () => ({ events: this.store.all(), lastSeq: this.store.lastSeq() }),
    );

    this.queue.handle<Record<string, never>, SyncLastSeqResponse>(
      QUEUE_TOPICS.syncLastSeq,
      () => ({ lastSeq: this.store.lastSeq() }),
    );

    this.queue.handle<SyncHasEventRequest, SyncHasEventResponse>(
      QUEUE_TOPICS.syncHasEvent,
      (request) => ({ exists: this.store.hasEvent(request.eventId) }),
    );

    this.queue.handle<Record<string, never>, SyncStateResponse>(
      QUEUE_TOPICS.syncState,
      () => ({
        nodeId: this.cluster.nodeId(),
        role: this.cluster.role(),
        term: this.cluster.term(),
        lastSeq: this.store.lastSeq(),
      }),
    );

    this.queue.subscribe<DomainEventDto>(QUEUE_TOPICS.domainEvents, () => {
      void this.consensus.replicatePending();
    });

    this.logger.info('Handlers de sync-service registrados', {
      topics: [
        QUEUE_TOPICS.syncAppend,
        QUEUE_TOPICS.syncEventsSince,
        QUEUE_TOPICS.syncEventsAll,
        QUEUE_TOPICS.syncLastSeq,
        QUEUE_TOPICS.syncHasEvent,
        QUEUE_TOPICS.syncState,
      ],
    });
  }

  applyRemote(events: DomainEventDto[]): Promise<number> {
    return this.consensus.applyRemote(events);
  }

  mergeIncoming(
    events: DomainEventDto[],
  ): Promise<{ accepted: number; lastSeq: number }> {
    return this.consensus.mergeIncoming(events);
  }

  replicatePending(): Promise<void> {
    return this.consensus.replicatePending();
  }

  syncWithPeer(): Promise<void> {
    return this.consensus.syncWithPeer();
  }

  onPeerState(peer: PeerStateDto): void {
    this.consensus.onPeerState(peer);
  }

  getPeerAckSeq(): number {
    return this.consensus.getPeerAckSeq();
  }

  resetPeerAck(seq: number): void {
    this.consensus.resetPeerAck(seq);
  }
}
