import { ScoreCalculator } from '../../domain/services/ScoreCalculator';
import type { IdempotencyGuard } from '../../domain/services/IdempotencyGuard';
import type { AnswerProps } from '../../domain/session/Answer';
import type { EventStore } from '../ports/EventStore';
import type { Clock } from '../ports/Clock';
import type { ConsensusReplicationUseCase } from './ConsensusReplicationUseCase';
import type { SessionProjectionService } from '../services/SessionProjectionService';
import { ANSWER_GRACE_MS } from '../services/QuestionTiming';
import { ConflictError, NotFoundError, ValidationError } from '../errors';

export interface SubmitAnswerInput {
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  eventId: string;
  submittedAt?: number;
}

export interface SubmitAnswerResult {
  accepted: boolean;
  duplicate: boolean;
  questionIndex: number;
  isCorrect: boolean;
  points: number;
  /** Puntaje acumulado del jugador tras aplicar esta respuesta. */
  totalScore: number;
  correctOptionIndex: number;
  latencyMs: number;
  receivedAt: number;
  seq: number;
  eventId: string;
}

export class SubmitAnswerUseCase {
  constructor(
    private readonly consensus: ConsensusReplicationUseCase,
    private readonly projection: SessionProjectionService,
    private readonly store: EventStore,
    private readonly clock: Clock,
    private readonly idempotency: IdempotencyGuard,
  ) {}

  execute(input: SubmitAnswerInput): SubmitAnswerResult {
    if (!input.eventId) throw new ValidationError('eventId requerido');
    if (!Number.isInteger(input.questionIndex) || input.questionIndex < 0) {
      throw new ValidationError('questionIndex inválido');
    }

    const receivedAt = this.clock.now();
    const state = this.projection.get(input.sessionId);
    if (!state) throw new NotFoundError('Sesión no encontrada');
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const existing = state.answers.find((a) => a.eventId === input.eventId);
    if (existing || this.idempotency.has(input.eventId) || this.store.hasEvent(input.eventId)) {
      return this.duplicateResult(
        state.quiz.questions,
        existing,
        input,
        receivedAt,
        state.players[input.playerId]?.score ?? 0,
      );
    }

    if (state.phase !== 'QUESTION') throw new ConflictError('No hay pregunta activa');
    if (state.currentQuestionIndex !== input.questionIndex) {
      throw new ConflictError('La pregunta enviada ya no está activa');
    }
    if (
      state.questionEndsAt !== null &&
      receivedAt > state.questionEndsAt + ANSWER_GRACE_MS
    ) {
      throw new ConflictError('El tiempo de respuesta se agotó');
    }

    const player = state.players[input.playerId];
    if (!player) throw new NotFoundError('El jugador no pertenece a la sesión');

    const question = state.quiz.questions[input.questionIndex];
    if (!question) throw new ValidationError('Pregunta inválida');
    if (
      !Number.isInteger(input.optionIndex) ||
      input.optionIndex < 0 ||
      input.optionIndex >= question.options.length
    ) {
      throw new ValidationError('Opción inválida');
    }

    const alreadyAnswered = state.answers.find(
      (a) => a.playerId === input.playerId && a.questionIndex === input.questionIndex,
    );
    if (alreadyAnswered) {
      return this.duplicateResult(
        state.quiz.questions,
        alreadyAnswered,
        input,
        receivedAt,
        state.players[input.playerId]?.score ?? 0,
      );
    }

    const isCorrect = input.optionIndex === question.correctOptionIndex;
    const submittedAt =
      input.submittedAt !== undefined && Number.isFinite(input.submittedAt)
        ? input.submittedAt
        : receivedAt;
    const latencyMs = Math.max(0, receivedAt - submittedAt);
    const score = ScoreCalculator.calculate({
      isCorrect,
      questionStartedAt: state.questionStartedAt ?? receivedAt,
      questionEndsAt: state.questionEndsAt ?? receivedAt,
      receivedAt,
    });

    const answer: AnswerProps = {
      eventId: input.eventId,
      sessionId: input.sessionId,
      playerId: input.playerId,
      questionIndex: input.questionIndex,
      optionIndex: input.optionIndex,
      submittedAt,
      receivedAt,
      latencyMs,
      isCorrect,
      points: score.points,
    };

    this.idempotency.mark(input.eventId);
    const event = this.consensus.append(
      'ANSWER_SUBMITTED',
      { answer },
      input.sessionId,
      { eventId: input.eventId },
    );

    const updated = this.projection.get(input.sessionId);
    const totalScore =
      updated?.players[input.playerId]?.score ?? player.score + score.points;

    return {
      accepted: true,
      duplicate: false,
      questionIndex: input.questionIndex,
      isCorrect,
      points: score.points,
      totalScore,
      correctOptionIndex: question.correctOptionIndex,
      latencyMs,
      receivedAt,
      seq: event.seq,
      eventId: input.eventId,
    };
  }

  private duplicateResult(
    questions: Array<{ correctOptionIndex: number }>,
    existing: AnswerProps | undefined,
    input: SubmitAnswerInput,
    receivedAt: number,
    totalScore: number,
  ): SubmitAnswerResult {
    const index = existing?.questionIndex ?? input.questionIndex;
    const correctOptionIndex = questions[index]?.correctOptionIndex ?? -1;
    return {
      accepted: true,
      duplicate: true,
      questionIndex: index,
      isCorrect: existing?.isCorrect ?? false,
      points: existing?.points ?? 0,
      totalScore,
      correctOptionIndex,
      latencyMs: existing?.latencyMs ?? 0,
      receivedAt,
      seq: this.store.lastSeq(),
      eventId: input.eventId,
    };
  }
}
