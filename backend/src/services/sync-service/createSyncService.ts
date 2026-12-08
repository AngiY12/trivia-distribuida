import type { Clock } from '../../shared/clock/Clock';
import type { SqliteDatabase } from '../../shared/database/SqliteDatabase';
import type { MessageQueue } from '../../shared/message-queue/VirtualMessageQueue';
import type { Logger } from '../../shared/logging/Logger';
import { ConsensusReplicationService } from './application/ConsensusReplicationService';
import { QueueSyncEventPublisher } from './application/QueueSyncEventPublisher';
import { SyncService } from './application/SyncService';
import { LeaderElection } from './infrastructure/LeaderElection';
import { SqliteEventStore } from './infrastructure/SqliteEventStore';
import { HttpPeerTransport } from './infrastructure/HttpPeerTransport';
import { HeartbeatScheduler } from './infrastructure/HeartbeatScheduler';
import { P2PReplicationReceiver } from './adapters/P2PReplicationReceiver';
import { RestClusterController } from './adapters/RestClusterController';
import type { SyncConfig } from './SyncConfig';

export interface SyncServiceDependencies {
  config: SyncConfig;
  database: SqliteDatabase;
  clock: Clock;
  logger: Logger;
  queue: MessageQueue;
}

export interface SyncModule {
  syncService: SyncService;
  election: LeaderElection;
  peer: HttpPeerTransport;
  eventStore: SqliteEventStore;
  scheduler: HeartbeatScheduler;
  p2pReceiver: P2PReplicationReceiver;
  clusterController: RestClusterController;
}

export function createSyncService(deps: SyncServiceDependencies): SyncModule {
  const store = new SqliteEventStore(deps.database);
  const election = new LeaderElection(
    deps.config.nodeId,
    deps.config.initialRole,
    () => deps.clock.now(),
    deps.config.heartbeatTimeoutMs,
  );
  const peer = new HttpPeerTransport(
    deps.config.peerUrl,
    deps.config.peerTimeoutMs,
  );
  const publisher = new QueueSyncEventPublisher(deps.queue);
  const consensus = new ConsensusReplicationService(
    deps.config.nodeId,
    store,
    peer,
    publisher,
    election,
    deps.clock,
    deps.logger,
  );
  const syncService = new SyncService(
    consensus,
    store,
    election,
    deps.queue,
    deps.logger,
  );
  syncService.registerHandlers();

  const scheduler = new HeartbeatScheduler(
    election,
    peer,
    syncService,
    store,
    deps.logger,
    deps.config.heartbeatIntervalMs,
  );
  const p2pReceiver = new P2PReplicationReceiver(
    election,
    syncService,
    store,
    deps.logger,
  );
  const clusterController = new RestClusterController(
    deps.config,
    election,
    store,
    deps.database,
  );

  return {
    syncService,
    election,
    peer,
    eventStore: store,
    scheduler,
    p2pReceiver,
    clusterController,
  };
}
