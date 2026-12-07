import { Router } from 'express';
import type { DomainEventDto, PeerStateDto } from '../../../shared/messages';
import type { Logger } from '../../../shared/logging/Logger';
import { NotLeaderError } from '../../../shared/errors';
import { asyncHandler } from '../../../shared/http';
import type { SyncEventStore } from '../domain/SyncEventStore';
import type { LeaderElection } from '../infrastructure/LeaderElection';
import type { SyncService } from '../application/SyncService';

/**
 * Canal P2P directo. Es parte de sync-service: solo él conoce heartbeats,
 * merge y el log de eventos.
 */
export class P2PReplicationReceiver {
  constructor(
    private readonly election: LeaderElection,
    private readonly sync: SyncService,
    private readonly store: SyncEventStore,
    private readonly logger: Logger,
  ) {}

  router(): Router {
    const router = Router();

    router.post(
      '/heartbeat',
      asyncHandler(async (req, res) => {
        const body = req.body as Partial<PeerStateDto> & { sentAt?: number };
        if (!body || typeof body.nodeId !== 'string') {
          res.status(400).json({ error: 'BAD_HEARTBEAT' });
          return;
        }
        const peer: PeerStateDto = {
          nodeId: body.nodeId,
          role: body.role === 'active' ? 'active' : 'passive',
          term: Number(body.term ?? 0),
          lastSeq: Number(body.lastSeq ?? 0),
        };
        const transition = this.election.onPeerHeartbeat(peer);
        this.sync.onPeerState(peer);
        if (transition.demoted) {
          void this.sync.syncWithPeer();
        }
        res.json(this.election.heartbeat(this.store.lastSeq()));
      }),
    );

    router.post(
      '/events',
      asyncHandler(async (req, res) => {
        const events = (req.body?.events ?? []) as DomainEventDto[];
        const ackSeq = await this.sync.applyRemote(events);
        res.json({ ackSeq });
      }),
    );

    router.get(
      '/events',
      asyncHandler(async (req, res) => {
        const since = Number(req.query.since ?? 0);
        res.json({ events: this.store.getSince(Number.isFinite(since) ? since : 0) });
      }),
    );

    router.get(
      '/all',
      asyncHandler(async (_req, res) => {
        res.json({ events: this.store.all() });
      }),
    );

    router.post(
      '/merge',
      asyncHandler(async (req, res) => {
        const events = (req.body?.events ?? []) as DomainEventDto[];
        try {
          res.json(await this.sync.mergeIncoming(events));
        } catch (error) {
          if (error instanceof NotLeaderError) {
            res.status(409).json({ error: error.code, message: error.message });
            return;
          }
          this.logger.error('Fallo al fusionar eventos P2P', { error: String(error) });
          res.status(500).json({ error: 'MERGE_FAILED' });
        }
      }),
    );

    router.get(
      '/state',
      asyncHandler(async (_req, res) => {
        res.json(this.election.heartbeat(this.store.lastSeq()));
      }),
    );

    return router;
  }
}
