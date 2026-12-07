import { randomUUID } from 'node:crypto';
import type {
  AnswerDto,
  ClusterRoleDto,
  DomainEventDto,
  QuizDto,
  SyncResetPayload,
} from '../../../shared/messages';
import type { Clock } from '../../../shared/clock/Clock';
import type { Logger } from '../../../shared/logging/Logger';
import { ConflictError, NotFoundError, ValidationError } from '../../../shared/errors';
import type { AnswerProps } from '../domain/Answer';
import type { IdempotencyGuard } from '../domain/IdempotencyGuard';
import { ScoreCalculator } from '../domain/ScoreCalculator';
import { Scoreboard, type ScoreboardEntry } from '../domain/Scoreboard';
import type { SessionState } from '../domain/SessionState';
import { ANSWER_GRACE_MS, resolveQuestionTimeLimitMs } from '../domain/QuestionTiming';
import type { QuizClient } from './QuizClient';
import type { SessionProjectionService } from './SessionProjectionService';
import type { SyncAppendInput, SyncClient } from './SyncClient';

export interface CreateSessionResult {
  sessionId: string;
  pin: string;
  quiz: QuizDto;
}

export interface JoinSessionResult {
  sessionId: string;
  playerId: string;
  pin: string;
}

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
  totalScore: number;
  correctOptionIndex: number;
  latencyMs: number;
  receivedAt: number;
  seq: number;
  eventId: string;
}

export interface ResumeSessionResult {
  state: SessionState;
  events: DomainEventDto[];
  lastSeq: number;
  nodeId: string;
  role: ClusterRoleDto;
  term: number;
}

/**
 * Límite de game-service. No conoce la red P2P ni el repositorio de quizzes:
 * escribe y lee por la cola virtual y mantiene únicamente su proyección local.
 */
export class GameService {
  constructor(
    private readonly projection: SessionProjectionService,
    private readonly quizzes: QuizClient,
    private readonly sync: SyncClient,
    private readonly clock: Clock,
    private readonly idempotency: IdempotencyGuard,
    private readonly logger: Logger,
  ) {}

  async initialize(): Promise<void> {
    const { events } = await this.sync.eventsAll();
    this.projection.rebuild(events);
    this.idempotency.clear();
    this.idempotency.seed(events.map((event) => event.eventId));
    this.logger.info('Read model de juego reconstruido', {
      events: events.length,
      sessions: this.projection.list().length,
    });
  }

  handleDomainEvent(event: DomainEventDto): void {
    this.projection.apply(event);
    if (event.type === 'ANSWER_SUBMITTED') {
      this.idempotency.mark(event.eventId);
    }
  }

  handleSyncReset(payload: SyncResetPayload): void {
    this.projection.rebuild(payload.events);
    this.idempotency.clear();
    this.idempotency.seed(payload.events.map((event) => event.eventId));
  }

  async createSession(quizId: string): Promise<CreateSessionResult> {
    const quiz = await this.quizzes.fetch(quizId);
    if (!quiz) throw new NotFoundError('Quiz no encontrado');

    const sessionId = randomUUID();
    const pin = this.generatePin();
    const now = this.clock.now();

    await this.append({
      type: 'SESSION_CREATED',
      payload: { sessionId, pin, quiz, createdAt: now },
      sessionId,
    });

    return { sessionId, pin, quiz };
  }

  async joinSession(pin: string, name: string): Promise<JoinSessionResult> {
    if (!pin || pin.trim().length === 0) throw new ValidationError('PIN requerido');
    if (!name || name.trim().length === 0) throw new ValidationError('Nombre requerido');

    const state = this.projection.findByPin(pin.trim());
    if (!state) throw new NotFoundError('No existe una sesión con ese PIN');
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const playerId = randomUUID();
    await this.append({
      type: 'PLAYER_JOINED',
      payload: { playerId, name: name.trim(), joinedAt: this.clock.now() },
      sessionId: state.id,
    });

    return { sessionId: state.id, playerId, pin: state.pin };
  }

  async startQuestion(sessionId: string, index?: number): Promise<SessionState> {
    const state = this.requireState(sessionId);
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const nextIndex = index ?? state.currentQuestionIndex + 1;
    if (state.phase === 'QUESTION' && state.currentQuestionIndex === nextIndex) {
      return state;
    }

    const question = state.quiz.questions[nextIndex];
    if (!question) throw new ValidationError('Índice de pregunta inválido');

    const now = this.clock.now();
    const endsAt = now + resolveQuestionTimeLimitMs(question);
    await this.append({
      type: 'QUESTION_STARTED',
      payload: {
        questionIndex: nextIndex,
        startedAt: now,
        endsAt,
        serverTime: now,
      },
      sessionId,
    });
    return this.requireState(sessionId);
  }

  async revealQuestion(sessionId: string): Promise<SessionState> {
    const state = this.requireState(sessionId);
    if (state.phase !== 'QUESTION') throw new ConflictError('No hay pregunta activa');
    await this.append({
      type: 'QUESTION_REVEALED',
      payload: { questionIndex: state.currentQuestionIndex },
      sessionId,
    });
    return this.requireState(sessionId);
  }

  async endSession(sessionId: string): Promise<SessionState> {
    const state = this.requireState(sessionId);
    if (state.phase === 'ENDED') return state;
    await this.append({
      type: 'SESSION_ENDED',
      payload: { endedAt: this.clock.now() },
      sessionId,
    });
    return this.requireState(sessionId);
  }

  async submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResult> {
    if (!input.eventId) throw new ValidationError('eventId requerido');
    if (!Number.isInteger(input.questionIndex) || input.questionIndex < 0) {
      throw new ValidationError('questionIndex inválido');
    }

    const receivedAt = this.clock.now();
    const state = this.requireState(input.sessionId);
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const existing = state.answers.find((answer) => answer.eventId === input.eventId);
    if (
      existing ||
      this.idempotency.has(input.eventId) ||
      (await this.sync.hasEvent(input.eventId))
    ) {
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
      (answer) =>
        answer.playerId === input.playerId &&
        answer.questionIndex === input.questionIndex,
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

    const event = await this.append({
      type: 'ANSWER_SUBMITTED',
      payload: { answer },
      sessionId: input.sessionId,
      eventId: input.eventId,
    });
    this.idempotency.mark(input.eventId);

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

  async advanceExpiredQuestions(now = this.clock.now()): Promise<string[]> {
    const advanced: string[] = [];

    for (const state of this.projection.list()) {
      if (state.phase !== 'QUESTION' || state.questionEndsAt === null) continue;
      if (now < state.questionEndsAt + ANSWER_GRACE_MS) continue;

      try {
        const nextIndex = state.currentQuestionIndex + 1;
        if (nextIndex < state.quiz.questions.length) {
          await this.startQuestion(state.id, nextIndex);
        } else {
          await this.endSession(state.id);
        }
        advanced.push(state.id);
      } catch (error) {
        this.logger.warn('No se pudo avanzar automáticamente la sesión', {
          sessionId: state.id,
          error: String(error),
        });
      }
    }
    return advanced;
  }

  getState(sessionId: string): SessionState {
    return this.requireState(sessionId);
  }

  findByPin(pin: string): SessionState {
    const state = this.projection.findByPin(pin);
    if (!state) throw new NotFoundError('No existe una sesión con ese PIN');
    return state;
  }

  listSessions(): SessionState[] {
    return this.projection.list();
  }

  scoreboard(sessionId: string): ScoreboardEntry[] {
    return Scoreboard.build(this.requireState(sessionId));
  }

  stateProjection(sessionId: string): SessionState | null {
    return this.projection.get(sessionId);
  }

  async resume(sessionId: string, sinceSeq = 0): Promise<ResumeSessionResult> {
    const state = this.projection.get(sessionId);
    if (!state) throw new NotFoundError('Sesión no encontrada');

    const [eventsResponse, cluster] = await Promise.all([
      this.sync.eventsSince(Math.max(0, sinceSeq), sessionId),
      this.sync.state(),
    ]);

    return {
      state,
      events: eventsResponse.events,
      lastSeq: eventsResponse.lastSeq,
      nodeId: cluster.nodeId,
      role: cluster.role,
      term: cluster.term,
    };
  }

  private async append(input: SyncAppendInput): Promise<DomainEventDto> {
    const event = await this.sync.append(input);
    this.handleDomainEvent(event);
    return event;
  }

  private async duplicateResult(
    questions: QuizDto['questions'],
    existing: AnswerProps | undefined,
    input: SubmitAnswerInput,
    receivedAt: number,
    totalScore: number,
  ): Promise<SubmitAnswerResult> {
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
      seq: await this.sync.lastSeq(),
      eventId: input.eventId,
    };
  }

  private requireState(sessionId: string): SessionState {
    const state = this.projection.get(sessionId);
    if (!state) throw new NotFoundError('Sesión no encontrada');
    return state;
  }

  private generatePin(): string {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const pin = String(Math.floor(100000 + Math.random() * 900000));
      if (!this.projection.findByPin(pin)) return pin;
    }
    throw new ConflictError('No se pudo generar un PIN único');
  }
}
