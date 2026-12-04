import type { Heartbeat } from '../../domain/events/DomainEvent';
import type { ClusterRole, ClusterRolePort } from '../../application/ports/ClusterRolePort';
import type { PeerState } from '../../application/ports/PeerTransport';

export interface ElectionTransition {
  roleChanged: boolean;
  promoted: boolean;
  demoted: boolean;
}

/**
 * Elección de líder activo-pasivo con términos y desempate determinista.
 *
 * Reglas anti split-brain:
 *  1. Gana el término mayor.
 *  2. A igual término, dos activos se resuelven por menor nodeId.
 *  3. Si ambos son pasivos, el menor nodeId se promueve.
 *  4. Un pasivo se promueve tras 1.5 s sin latidos del peer.
 */
export class LeaderElection implements ClusterRolePort {
  private currentRole: ClusterRole;
  private currentTerm: number;
  private lastPeerSeenAt: number;
  private lastPeer: PeerState | null = null;

  constructor(
    private readonly id: string,
    initialRole: ClusterRole,
    private readonly now: () => number,
    private readonly timeoutMs = 1500,
    initialTerm = 0,
  ) {
    this.currentRole = initialRole;
    this.currentTerm = initialTerm;
    this.lastPeerSeenAt = now();
  }

  nodeId(): string {
    return this.id;
  }

  role(): ClusterRole {
    return this.currentRole;
  }

  term(): number {
    return this.currentTerm;
  }

  isLeader(): boolean {
    return this.currentRole === 'active';
  }

  heartbeat(lastSeq: number): Heartbeat {
    return {
      nodeId: this.id,
      role: this.currentRole,
      term: this.currentTerm,
      lastSeq,
      sentAt: this.now(),
    };
  }

  onPeerHeartbeat(peer: PeerState): ElectionTransition {
    const before = this.currentRole;
    this.lastPeerSeenAt = this.now();
    this.lastPeer = peer;

    if (peer.term > this.currentTerm) {
      // El peer tiene un término más reciente: es la autoridad.
      this.currentTerm = peer.term;
      this.currentRole = 'passive';
    } else if (peer.term === this.currentTerm) {
      if (this.currentRole === 'active' && peer.role === 'active') {
        // Split-brain: gana el nodeId lexicográficamente menor.
        if (this.id > peer.nodeId) this.currentRole = 'passive';
      } else if (this.currentRole === 'passive' && peer.role === 'passive') {
        // Nadie lidera: desempate determinista.
        if (this.id < peer.nodeId) this.promote();
      }
    } else if (this.currentRole === 'passive' && peer.role === 'active') {
      // Mi término es mayor que el del peer activo: asumo el liderazgo.
      this.currentRole = 'active';
    }

    return {
      roleChanged: before !== this.currentRole,
      promoted: before !== 'active' && this.currentRole === 'active',
      demoted: before === 'active' && this.currentRole !== 'active',
    };
  }

  checkTimeout(): ElectionTransition {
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

  lastPeerState(): PeerState | null {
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
