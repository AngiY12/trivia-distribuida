import type { DomainEventDto, HeartbeatDto, PeerStateDto } from '../../../shared/messages';

export interface PeerTransport {
  sendHeartbeat(heartbeat: HeartbeatDto): Promise<PeerStateDto>;
  sendEvents(events: DomainEventDto[]): Promise<{ ackSeq: number }>;
  fetchAllEvents(): Promise<DomainEventDto[]>;
  fetchEventsSince(seq: number): Promise<DomainEventDto[]>;
  mergeEvents(events: DomainEventDto[]): Promise<{ accepted: number; lastSeq: number }>;
  fetchPeerState(): Promise<PeerStateDto>;
}
