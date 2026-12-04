import { Router } from 'express';
import type { DomainEvent } from '../../domain/events/DomainEvent';
import type { EventStore } from '../../application/ports/EventStore';
import type { Logger } from '../../application/ports/Logger';
import type { PeerState } from '../../application/ports/PeerTransport';
import type { ConsensusReplicationUseCase } from '../../application/usecases/ConsensusReplicationUseCase';
import type { LeaderElection } from '../../infrastructure/cluster/LeaderElection';
import { NotLeaderError } from '../../application/errors';

/**
 * Receptor del canal P2P directo. Cada nodo expone estos endpoints al peer.
 * No hay proxy ni balanceador: el peer los invoca directamente.
 */
export class P2PReplicationReceiver {
  constructor(
    private readonly election: LeaderElection,
    private readonly consensus: ConsensusReplicationUseCase,
    private readonly store: EventStore,
    private readonly logger: Logger,
  ) {}

  router(): Router {
    const router = Router();

    router.post('/heartbeat', (req, res) => {
      const body = req.body as Partial<PeerState> & { sentAt?: number };
      if (!body || typeof body.nodeId !== 'string') {
        res.status(400).json({ error: 'BAD_HEARTBEAT' });
        return;
      }
      const peer: PeerState = {
        nodeId: body.nodeId,
        role: body.role === 'active' ? 'active' : 'passive',
        term: Number(body.term ?? 0),
        lastSeq: Number(body.lastSeq ?? 0),
      };
      const transition = this.election.onPeerHeartbeat(peer);
      this.consensus.onPeerState(peer);
      if (transition.demoted) {
        void this.consensus.syncWithPeer();
      }
      res.json(this.election.heartbeat(this.store.lastSeq()));
    });

    router.post('/events', (req, res) => {
      const events = (req.body?.events ?? []) as DomainEvent[];
      const ackSeq = this.consensus.applyRemote(events);
      res.json({ ackSeq });
    });

    router.get('/events', (req, res) => {
      const since = Number(req.query.since ?? 0);
      res.json({ events: this.store.getSince(Number.isFinite(since) ? since : 0) });
    });

    router.get('/all', (_req, res) => {
      res.json({ events: this.store.all() });
    });

    router.post('/merge', (req, res) => {
      const events = (req.body?.events ?? []) as DomainEvent[];
      try {
        res.json(this.consensus.mergeIncoming(events));
      } catch (error) {
        if (error instanceof NotLeaderError) {
          res.status(409).json({ error: error.code, message: error.message });
          return;
        }
        this.logger.error('Fallo al fusionar eventos P2P', { error: String(error) });
        res.status(500).json({ error: 'MERGE_FAILED' });
      }
    });

    router.get('/state', (_req, res) => {
      res.json(this.election.heartbeat(this.store.lastSeq()));
    });

    return router;
  }
}
