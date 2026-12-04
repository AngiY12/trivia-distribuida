import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { EventStore } from '../../application/ports/EventStore';
import type { Logger } from '../../application/ports/Logger';
import type { EventBus } from '../../application/services/EventBus';
import type { SessionProjectionService } from '../../application/services/SessionProjectionService';
import type { LeaderElection } from '../../infrastructure/cluster/LeaderElection';

/**
 * Adaptador de entrada en tiempo real. El Smart Client se conecta
 * directamente al nodo activo; tras un failover se reconecta al otro nodo.
 */
export class WebSocketSessionHandler {
  private wss: WebSocketServer | null = null;

  constructor(
    private readonly server: Server,
    private readonly store: EventStore,
    private readonly projection: SessionProjectionService,
    private readonly bus: EventBus,
    private readonly election: LeaderElection,
    private readonly logger: Logger,
  ) {}

  start(): void {
    this.wss = new WebSocketServer({ noServer: true });

    this.server.on('upgrade', (req, socket, head) => {
      let pathname = '/';
      try {
        pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      } catch {
        pathname = '/';
      }
      if (pathname !== '/ws') {
        socket.destroy();
        return;
      }
      this.wss!.handleUpgrade(req, socket, head, (ws) => {
        this.wss!.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws, req) => {
      this.onConnection(ws, req as IncomingMessage);
    });

    this.logger.info('WebSocket handler escuchando en /ws');
  }

  close(): void {
    this.wss?.close();
    this.wss = null;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      ws.close();
      return;
    }

    const sessionId = url.searchParams.get('sessionId');
    const sinceParam = Number(url.searchParams.get('since') ?? 0);
    const since = Number.isFinite(sinceParam) ? sinceParam : 0;

    const send = (payload: unknown): void => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    send({
      type: 'HELLO',
      nodeId: this.election.nodeId(),
      role: this.election.role(),
      term: this.election.term(),
      lastSeq: this.store.lastSeq(),
      serverTime: Date.now(),
    });

    if (sessionId) {
      const state = this.projection.get(sessionId);
      if (state) {
        send({
          type: 'SNAPSHOT',
          state,
          lastSeq: this.store.lastSeq(),
          serverTime: Date.now(),
        });
      }
      const missed = this.store
        .getSince(since)
        .filter((event) => event.sessionId === sessionId);
      if (missed.length > 0) {
        send({ type: 'EVENTS', events: missed });
      }
    }

    const unsubscribe = this.bus.subscribe((event) => {
      if (sessionId && event.sessionId !== sessionId) return;
      send({ type: 'EVENT', event });
    });

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as { type?: string };
        if (message.type === 'PING') {
          send({
            type: 'PONG',
            serverTime: Date.now(),
            lastSeq: this.store.lastSeq(),
            role: this.election.role(),
            term: this.election.term(),
          });
        }
      } catch {
        // Mensaje inválido: se ignora.
      }
    });

    ws.on('close', unsubscribe);
    ws.on('error', unsubscribe);
  }
}
