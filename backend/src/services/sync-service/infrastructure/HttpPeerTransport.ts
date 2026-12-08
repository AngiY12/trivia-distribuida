import type { DomainEventDto, HeartbeatDto, PeerStateDto } from '../../../shared/messages';
import type { PeerTransport } from '../domain/PeerTransport';

/**
 * Cliente P2P directo de sync-service. El resto de servicios no conoce
 * este transporte ni la URL del peer.
 */
export class HttpPeerTransport implements PeerTransport {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 2500) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
  }

  sendHeartbeat(heartbeat: HeartbeatDto): Promise<PeerStateDto> {
    return this.request<PeerStateDto>('/p2p/heartbeat', {
      method: 'POST',
      body: JSON.stringify(heartbeat),
    });
  }

  sendEvents(events: DomainEventDto[]): Promise<{ ackSeq: number }> {
    return this.request<{ ackSeq: number }>('/p2p/events', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
  }

  async fetchAllEvents(): Promise<DomainEventDto[]> {
    const response = await this.request<{ events: DomainEventDto[] }>('/p2p/all', {
      method: 'GET',
    });
    return response.events;
  }

  async fetchEventsSince(seq: number): Promise<DomainEventDto[]> {
    const response = await this.request<{ events: DomainEventDto[] }>(
      `/p2p/events?since=${seq}`,
      { method: 'GET' },
    );
    return response.events;
  }

  mergeEvents(events: DomainEventDto[]): Promise<{ accepted: number; lastSeq: number }> {
    return this.request<{ accepted: number; lastSeq: number }>('/p2p/merge', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
  }

  fetchPeerState(): Promise<PeerStateDto> {
    return this.request<PeerStateDto>('/p2p/state', { method: 'GET' });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`P2P ${path} respondió ${response.status}`);
    }
    return (await response.json()) as T;
  }
}
