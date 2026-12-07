import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { DomainEventDto } from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import type { Logger } from '../../../shared/logging/Logger';
import type { GameService } from '../application/GameService';
import type { SyncClient } from '../application/SyncClient';

/**
 * Adaptador WebSocket de game-service.
 * El Smart Client se conecta directamente al nodo elegido; no hay proxy.
 */
export class WebSocketSessionHandler {
  private wss: WebSocketServer | null = null;

  constructor(
    private readonly server: Server,
    private readonly game: GameService,
    private readonly sync: SyncClient,
    private readonly queue: MessageQueue,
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
      void this.onConnection(ws, req as IncomingMessage);
    });

    this.logger.info('WebSocket handler escuchando en /ws');
  }

  close(): void {
    this.wss?.close();
    this.wss = null;
  }

  private async onConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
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

    try {
      const cluster = await this.sync.state();
      send({
        type: 'HELLO',
        nodeId: cluster.nodeId,
        role: cluster.role,
        term: cluster.term,
        lastSeq: cluster.lastSeq,
        serverTime: Date.now(),
      });

      if (sessionId) {
        const state = this.game.stateProjection(sessionId);
        if (state) {
          send({
            type: 'SNAPSHOT',
            state,
            lastSeq: cluster.lastSeq,
            serverTime: Date.now(),
          });
        }
        const missed = await this.sync.eventsSince(since, sessionId);
        if (missed.events.length > 0) {
          send({ type: 'EVENTS', events: missed.events });
        }
      }
    } catch (error) {
      this.logger.warn('No se pudo enviar el estado inicial por WebSocket', {
        error: String(error),
      });
    }

    const unsubscribe = this.queue.subscribe<DomainEventDto>(
      QUEUE_TOPICS.domainEvents,
      (event) => {
        if (sessionId && event.sessionId !== sessionId) return;
        send({ type: 'EVENT', event });
      },
    );

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as { type?: string };
        if (message.type === 'PING') {
          void this.sync
            .state()
            .then((cluster) =>
              send({
                type: 'PONG',
                serverTime: Date.now(),
                lastSeq: cluster.lastSeq,
                role: cluster.role,
                term: cluster.term,
              }),
            )
            .catch(() => undefined);
        }
      } catch {
        // Mensaje inválido: se ignora.
      }
    });

    ws.on('close', unsubscribe);
    ws.on('error', unsubscribe);
  }
}
