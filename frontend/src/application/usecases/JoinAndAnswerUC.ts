import type {
  OutboxItem,
  SubmitAnswerResponse,
} from '../../domain/models';
import type {
  LocalStateStore,
  OutboxRepository,
  QuizGateway,
} from '../ports';
import { isTerminalGatewayError } from '../errors';
import { createEventId } from '../uuid';

export interface SubmitAnswerParams {
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
}

/**
 * Une al jugador y envía respuestas de forma idempotente.
 * Cada respuesta se persiste primero en el outbox (PENDING); si el envío
 * falla por caída del nodo, SyncOutbox la reintenta tras el failover.
 */
export class JoinAndAnswerUC {
  constructor(
    private readonly gateway: QuizGateway,
    private readonly outbox: OutboxRepository,
    private readonly local: LocalStateStore,
  ) {}

  async join(
    pin: string,
    name: string,
  ): Promise<{ sessionId: string; playerId: string; pin: string }> {
    const result = await this.gateway.joinSession(pin, name);
    this.local.save({
      player: {
        playerId: result.playerId,
        name,
        sessionId: result.sessionId,
        pin: result.pin,
      },
    });
    return result;
  }

  async submitAnswer(
    params: SubmitAnswerParams,
  ): Promise<SubmitAnswerResponse | null> {
    const eventId = createEventId();
    const submittedAt = Date.now();

    const item: OutboxItem = {
      eventId,
      type: 'SUBMIT_ANSWER',
      sessionId: params.sessionId,
      playerId: params.playerId,
      questionIndex: params.questionIndex,
      optionIndex: params.optionIndex,
      submittedAt,
      status: 'PENDING',
      createdAt: submittedAt,
    };

    await this.outbox.enqueue(item);

    try {
      const result = await this.gateway.submitAnswer({ ...params, eventId, submittedAt });
      await this.outbox.markAck(eventId);
      await this.outbox.clearAcked();
      return result;
    } catch (error) {
      if (isTerminalGatewayError(error)) {
        await this.outbox.markAck(eventId);
        await this.outbox.clearAcked();
        throw error;
      }
      return null;
    }
  }
}
