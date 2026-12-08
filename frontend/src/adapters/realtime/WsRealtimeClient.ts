import type {
  DomainEventModel,
  SessionModel,
} from '../../domain/models';
import type {
  RealtimeClient,
  RealtimeHandlers,
  RealtimeHello,
  RealtimePong,
} from '../../application/ports';

/**
 * Cliente WebSocket del Smart Client. Se conecta directamente al nodo
 * activo; el controlador lo reconecta tras un failover.
 */
export class WsRealtimeClient implements RealtimeClient {
  private socket: WebSocket | null = null;
  private pingTimer: number | null = null;
  private handlers: RealtimeHandlers = {};
  private lastSocketError: string | null = null;

  connect(
    baseUrl: string,
    sessionId: string | null,
    sinceSeq: number,
    handlers: RealtimeHandlers,
  ): void {
    this.disconnect();
    this.handlers = handlers;
    this.lastSocketError = null;

    const wsBase = baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const query = new URLSearchParams();
    if (sessionId) query.set('sessionId', sessionId);
    query.set('since', String(sinceSeq));

    let socket: WebSocket;
    try {
      socket = new WebSocket(`${wsBase}/ws?${query.toString()}`);
    } catch {
      handlers.onClose?.({
        code: 0,
        reason: 'no se pudo crear el WebSocket',
        wasClean: false,
      });
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.lastSocketError = null;
      handlers.onOpen?.();
      this.startPing();
    };

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as {
          type?: string;
          [key: string]: unknown;
        };
        switch (message.type) {
          case 'HELLO':
            handlers.onHello?.(message as unknown as RealtimeHello);
            break;
          case 'SNAPSHOT':
            handlers.onSnapshot?.(
              message.state as SessionModel,
              Number(message.lastSeq ?? 0),
              Number(message.serverTime ?? 0) || undefined,
            );
            break;
          case 'EVENTS':
            handlers.onEvents?.((message.events ?? []) as DomainEventModel[]);
            break;
          case 'EVENT':
            handlers.onEvent?.(message.event as DomainEventModel);
            break;
          case 'PONG':
            handlers.onPong?.(message as unknown as RealtimePong);
            break;
          default:
            break;
        }
      } catch {
        // Mensaje inválido: se ignora.
      }
    };

    socket.onclose = (event) => {
      this.stopPing();
      const reason =
        event.reason ||
        this.lastSocketError ||
        (event.wasClean ? 'cierre normal' : 'cierre anormal de red/WebSocket');
      handlers.onClose?.({
        code: event.code,
        reason,
        wasClean: event.wasClean,
      });
    };

    socket.onerror = () => {
      this.lastSocketError = 'error de WebSocket';
      // onclose se encarga de reconectar y evaluar el failover.
    };
  }

  send(payload: unknown): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(payload));
    }
  }

  ping(): void {
    this.send({ type: 'PING' });
  }

  isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  disconnect(): void {
    this.stopPing();
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      try {
        this.socket.close();
      } catch {
        // noop
      }
      this.socket = null;
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => this.ping(), 1000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
