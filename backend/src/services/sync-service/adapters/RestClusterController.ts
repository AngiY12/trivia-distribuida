import { Router } from 'express';
import type { SqliteDatabase } from '../../../shared/database/SqliteDatabase';
import type { SyncConfig } from '../SyncConfig';
import type { SyncEventStore } from '../domain/SyncEventStore';
import type { LeaderElection } from '../infrastructure/LeaderElection';

export class RestClusterController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly config: SyncConfig,
    private readonly election: LeaderElection,
    private readonly store: SyncEventStore,
    private readonly database: SqliteDatabase,
  ) {}

  router(): Router {
    const router = Router();

    router.get('/health', (_req, res) => {
      res.json(this.health());
    });

    router.get('/cluster', (_req, res) => {
      res.json(this.cluster());
    });

    return router;
  }

  health(): Record<string, unknown> {
    return {
      status: 'ok',
      nodeId: this.config.nodeId,
      role: this.election.role(),
      term: this.election.term(),
      lastSeq: this.store.lastSeq(),
      journalMode: this.database.journalMode,
      uptimeMs: Date.now() - this.startedAt,
      peerId: this.config.peerId,
      msSincePeerHeartbeat: this.election.msSincePeerHeartbeat(),
      now: Date.now(),
    };
  }

  cluster(): Record<string, unknown> {
    return {
      ...this.health(),
      peerUrl: this.config.peerUrl,
      peerState: this.election.lastPeerState(),
      events: this.store.count(),
    };
  }
}
