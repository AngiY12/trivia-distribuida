import type { DomainEvent, Heartbeat } from '../../domain/events/DomainEvent';

export interface PeerState {
  nodeId: string;
  role: 'active' | 'passive';
  term: number;
  lastSeq: number;
}

/**
 * Canal P2P directo nodo-a-nodo (sin proxy). Implementado por HTTP,
 * pero la capa de aplicación desconoce el transporte concreto.
 */
export interface PeerTransport {
  sendHeartbeat(heartbeat: Heartbeat): Promise<PeerState>;
  sendEvents(events: DomainEvent[]): Promise<{ ackSeq: number }>;
  fetchAllEvents(): Promise<DomainEvent[]>;
  fetchEventsSince(seq: number): Promise<DomainEvent[]>;
  mergeEvents(events: DomainEvent[]): Promise<{ accepted: number; lastSeq: number }>;
  fetchPeerState(): Promise<PeerState>;
}
