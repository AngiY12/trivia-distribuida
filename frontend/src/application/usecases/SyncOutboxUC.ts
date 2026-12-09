import type { OutboxRepository, QuizGateway } from '../ports';
import { isTerminalGatewayError } from '../errors';

export interface FlushResult {
  sent: number;
  remaining: number;
}

/**
 * Vacía la cola outbox hacia el nodo activo.
 * - Respuestas idempotentes (mismo eventId): el servidor deduplica.
 * - Errores 4xx terminales se marcan ACK para no bloquear la cola.
 * - Errores de red/NOT_LEADER dejan el ítem PENDING para reintento.
 */
export class SyncOutboxUC {
  constructor(
    private readonly gateway: QuizGateway,
    private readonly outbox: OutboxRepository,
  ) {}

  async flush(): Promise<FlushResult> {
    const pending = await this.outbox.pending();
    if (pending.length === 0) {
      return { sent: 0, remaining: 0 };
    }

    let sent = 0;
    let acked = false;

    for (const item of pending) {
      const nodeId = this.gateway.getActiveNodeId();
      try {
        await this.gateway.submitAnswer({
          sessionId: item.sessionId,
          playerId: item.playerId,
          questionIndex: item.questionIndex,
          optionIndex: item.optionIndex,
          eventId: item.eventId,
          submittedAt: item.submittedAt,
        });
        await this.outbox.markAttempt(item.eventId, nodeId);
        await this.outbox.markAck(item.eventId);
        acked = true;
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.outbox.markAttempt(item.eventId, nodeId, message);
        if (isTerminalGatewayError(error)) {
          await this.outbox.markAck(item.eventId);
          acked = true;
          sent += 1;
          continue;
        }
        break;
      }
    }

    if (acked) {
      await this.outbox.pruneAcked(20);
    }

    return { sent, remaining: pending.length - sent };
  }
}
