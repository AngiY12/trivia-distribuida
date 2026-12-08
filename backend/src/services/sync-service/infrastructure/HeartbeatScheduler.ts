import type { Logger } from '../../../shared/logging/Logger';
import type { PeerTransport } from '../domain/PeerTransport';
import type { SyncEventStore } from '../domain/SyncEventStore';
import type { ClusterRoleDto } from '../../../shared/messages';
import type { LeaderElection } from './LeaderElection';

export interface SyncReplicationPort {
  replicatePending(): Promise<void>;
  syncWithPeer(): Promise<void>;
  onPeerState(peer: { nodeId: string; role: ClusterRoleDto; term: number; lastSeq: number }): void;
}

/**
 * Heartbeats, promoción por timeout y replicación de sync-service.
 */
export class HeartbeatScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticks = 0;
  private lastRole: ClusterRoleDto;

  constructor(
    private readonly election: LeaderElection,
    private readonly peer: PeerTransport,
    private readonly sync: SyncReplicationPort,
    private readonly store: SyncEventStore,
    private readonly logger: Logger,
    private readonly intervalMs = 1000,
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

      try {
        const heartbeat = this.election.heartbeat(this.store.lastSeq());
        const peerState = await this.peer.sendHeartbeat(heartbeat);
        const transition = this.election.onPeerHeartbeat(peerState);
        this.sync.onPeerState(peerState);
        if (transition.demoted) {
          this.logger.warn('Degradado a pasivo por heartbeat del peer', {
            term: this.election.term(),
            peer: peerState.nodeId,
          });
          void this.sync.syncWithPeer();
        }
      } catch {
        // Peer caído o inalcanzable. El timeout se evalúa después del intento
        // para no promover por un bloqueo local del scheduler.
      }

      const timeoutTransition = this.election.checkTimeout();
      if (timeoutTransition.promoted) {
        this.logger.warn('Promoción automática por timeout de heartbeat', {
          term: this.election.term(),
          msSincePeerHeartbeat: this.election.msSincePeerHeartbeat(),
        });
      }

      this.detectRoleChange();

      if (this.election.isLeader()) {
        await this.sync.replicatePending();
      } else if (this.ticks % 4 === 0) {
        await this.sync.syncWithPeer();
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
