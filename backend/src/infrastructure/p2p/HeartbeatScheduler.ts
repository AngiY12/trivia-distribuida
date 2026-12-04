import type { EventStore } from '../../application/ports/EventStore';
import type { Logger } from '../../application/ports/Logger';
import type { PeerTransport } from '../../application/ports/PeerTransport';
import type { ConsensusReplicationUseCase } from '../../application/usecases/ConsensusReplicationUseCase';
import type { LeaderElection } from '../cluster/LeaderElection';

/**
 * Programador del canal P2P: envía heartbeats cada 500 ms, dispara la
 * promoción tras 1.5 s sin latidos, reintenta replicación y sincroniza
 * a los seguidores cuando detecta divergencia.
 */
export class HeartbeatScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticks = 0;
  private lastRole: 'active' | 'passive';

  constructor(
    private readonly election: LeaderElection,
    private readonly peer: PeerTransport,
    private readonly consensus: ConsensusReplicationUseCase,
    private readonly store: EventStore,
    private readonly logger: Logger,
    private readonly intervalMs = 500,
  ) {
    this.lastRole = election.role();
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      this.ticks += 1;

      const timeoutTransition = this.election.checkTimeout();
      if (timeoutTransition.promoted) {
        this.logger.warn('Promoción automática por timeout de heartbeat', {
          term: this.election.term(),
        });
      }

      try {
        const heartbeat = this.election.heartbeat(this.store.lastSeq());
        const peerState = await this.peer.sendHeartbeat(heartbeat);
        const transition = this.election.onPeerHeartbeat(peerState);
        this.consensus.onPeerState(peerState);
        if (transition.demoted) {
          this.logger.warn('Degradado a pasivo por heartbeat del peer', {
            term: this.election.term(),
            peer: peerState.nodeId,
          });
          void this.consensus.syncWithPeer();
        }
      } catch {
        // Peer caído o inalcanzable: la elección por timeout decide.
      }

      this.detectRoleChange();

      if (this.election.isLeader()) {
        await this.consensus.replicatePending();
      } else if (this.ticks % 4 === 0) {
        await this.consensus.syncWithPeer();
      }
    } finally {
      this.running = false;
    }
  }

  private detectRoleChange(): void {
    const role = this.election.role();
    if (role !== this.lastRole) {
      this.logger.warn('Cambio de rol del nodo', {
        from: this.lastRole,
        to: role,
        term: this.election.term(),
      });
      this.lastRole = role;
    }
  }
}
