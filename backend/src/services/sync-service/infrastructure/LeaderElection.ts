import type {
  ClusterRoleDto,
  ElectionTransitionDto,
  HeartbeatDto,
  PeerStateDto,
} from '../../../shared/messages';
import type { ClusterRolePort } from '../domain/ClusterRolePort';

/**
 * Elección de líder activo-pasivo con términos y desempate determinista.
 * Vive dentro de sync-service y no conoce a quiz-service ni a game-service.
 */
export class LeaderElection implements ClusterRolePort {
  private currentRole: ClusterRoleDto;
  private currentTerm: number;
  private lastPeerSeenAt: number;
  private lastPeer: PeerStateDto | null = null;

  constructor(
    private readonly id: string,
    initialRole: ClusterRoleDto,
    private readonly now: () => number,
    private readonly timeoutMs = 5000,
    initialTerm = 0,
  ) {
    this.currentRole = initialRole;
    this.currentTerm = initialTerm;
    this.lastPeerSeenAt = now();
  }

  nodeId(): string {
    return this.id;
  }

  role(): ClusterRoleDto {
    return this.currentRole;
  }

  term(): number {
    return this.currentTerm;
  }

  isLeader(): boolean {
    return this.currentRole === 'active';
  }

  heartbeat(lastSeq: number): HeartbeatDto {
    return {
      nodeId: this.id,
      role: this.currentRole,
      term: this.currentTerm,
      lastSeq,
      sentAt: this.now(),
    };
  }

  onPeerHeartbeat(peer: PeerStateDto): ElectionTransitionDto {
    const before = this.currentRole;
    this.lastPeerSeenAt = this.now();
    this.lastPeer = peer;

    if (peer.term > this.currentTerm) {
      this.currentTerm = peer.term;
      this.currentRole = 'passive';
    } else if (peer.term === this.currentTerm) {
      if (this.currentRole === 'active' && peer.role === 'active') {
        if (this.id > peer.nodeId) this.currentRole = 'passive';
      } else if (this.currentRole === 'passive' && peer.role === 'passive') {
        if (this.id < peer.nodeId) this.promote();
      }
    }
    // Si el peer tiene un término anterior, su rol es obsoleto y no puede
    // forzar una promoción local. Esto evita el split-brain por latidos viejos.

    return {
      roleChanged: before !== this.currentRole,
      promoted: before !== 'active' && this.currentRole === 'active',
      demoted: before === 'active' && this.currentRole !== 'active',
    };
  }

  checkTimeout(): ElectionTransitionDto {
    const before = this.currentRole;
    if (
      this.currentRole === 'passive' &&
      this.now() - this.lastPeerSeenAt > this.timeoutMs
    ) {
      this.promote();
    }
    return {
      roleChanged: before !== this.currentRole,
      promoted: before !== 'active' && this.currentRole === 'active',
      demoted: before === 'active' && this.currentRole !== 'active',
    };
  }

  lastPeerState(): PeerStateDto | null {
    return this.lastPeer;
  }

  msSincePeerHeartbeat(): number {
    return this.now() - this.lastPeerSeenAt;
  }

  private promote(): void {
    this.currentTerm += 1;
    this.currentRole = 'active';
  }
}
