import type { DomainEvent, Heartbeat } from '../../domain/events/DomainEvent';
import type { PeerState, PeerTransport } from '../../application/ports/PeerTransport';

/**
 * Cliente P2P directo. Usa HTTP como transporte entre nodos (sin proxy,
 * sin balanceador). Los timeouts cortos permiten detectar la caída del peer
 * dentro de la ventana de 1.5 s del algoritmo de elección.
 */
export class HttpPeerTransport implements PeerTransport {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 1200) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
  }

  sendHeartbeat(heartbeat: Heartbeat): Promise<PeerState> {
    return this.request<PeerState>('/p2p/heartbeat', {
      method: 'POST',
      body: JSON.stringify(heartbeat),
    });
  }

  sendEvents(events: DomainEvent[]): Promise<{ ackSeq: number }> {
    return this.request<{ ackSeq: number }>('/p2p/events', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
  }

  async fetchAllEvents(): Promise<DomainEvent[]> {
    const response = await this.request<{ events: DomainEvent[] }>('/p2p/all', {
      method: 'GET',
    });
    return response.events;
  }

  async fetchEventsSince(seq: number): Promise<DomainEvent[]> {
    const response = await this.request<{ events: DomainEvent[] }>(
      `/p2p/events?since=${seq}`,
      { method: 'GET' },
    );
    return response.events;
  }

  mergeEvents(events: DomainEvent[]): Promise<{ accepted: number; lastSeq: number }> {
    return this.request<{ accepted: number; lastSeq: number }>('/p2p/merge', {
      method: 'POST',
      body: JSON.stringify({ events }),
    });
  }

  fetchPeerState(): Promise<PeerState> {
    return this.request<PeerState>('/p2p/state', { method: 'GET' });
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
