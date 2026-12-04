import { randomUUID } from 'node:crypto';
import type { QuizProps } from '../../domain/quiz/Quiz';
import type { SessionState } from '../../domain/session/SessionState';
import type { QuizRepository } from '../ports/QuizRepository';
import type { Clock } from '../ports/Clock';
import type { ConsensusReplicationUseCase } from './ConsensusReplicationUseCase';
import type { SessionProjectionService } from '../services/SessionProjectionService';
import { ANSWER_GRACE_MS, resolveQuestionTimeLimitMs } from '../services/QuestionTiming';
import { ConflictError, NotFoundError, ValidationError } from '../errors';

export interface CreateSessionResult {
  sessionId: string;
  pin: string;
  quiz: QuizProps;
}

export interface JoinSessionResult {
  sessionId: string;
  playerId: string;
  pin: string;
}

export class LiveSessionUseCase {
  constructor(
    private readonly quizzes: QuizRepository,
    private readonly consensus: ConsensusReplicationUseCase,
    private readonly projection: SessionProjectionService,
    private readonly clock: Clock,
  ) {}

  createSession(quizId: string): CreateSessionResult {
    const quiz = this.quizzes.findById(quizId);
    if (!quiz) throw new NotFoundError('Quiz no encontrado');

    const sessionId = randomUUID();
    const pin = this.generatePin();
    const now = this.clock.now();

    this.consensus.append(
      'SESSION_CREATED',
      { sessionId, pin, quiz: quiz.toJSON(), createdAt: now },
      sessionId,
    );

    return { sessionId, pin, quiz: quiz.toJSON() };
  }

  joinSession(pin: string, name: string): JoinSessionResult {
    if (!pin || pin.trim().length === 0) throw new ValidationError('PIN requerido');
    if (!name || name.trim().length === 0) throw new ValidationError('Nombre requerido');

    const state = this.projection.findByPin(pin.trim());
    if (!state) throw new NotFoundError('No existe una sesión con ese PIN');
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const playerId = randomUUID();
    this.consensus.append(
      'PLAYER_JOINED',
      { playerId, name: name.trim(), joinedAt: this.clock.now() },
      state.id,
    );

    return { sessionId: state.id, playerId, pin: state.pin };
  }

  startQuestion(sessionId: string, index?: number): SessionState {
    const state = this.requireState(sessionId);
    if (state.phase === 'ENDED') throw new ConflictError('La sesión ya terminó');

    const nextIndex = index ?? state.currentQuestionIndex + 1;
    if (state.phase === 'QUESTION' && state.currentQuestionIndex === nextIndex) {
      return state;
    }
    const question = state.quiz.questions[nextIndex];
    if (!question) throw new ValidationError('Índice de pregunta inválido');

    const now = this.clock.now();
    const timeLimitMs = resolveQuestionTimeLimitMs(question);
    const questionEndsAt = now + timeLimitMs;
    this.consensus.append(
      'QUESTION_STARTED',
      {
        questionIndex: nextIndex,
        startedAt: now,
        endsAt: questionEndsAt,
        serverTime: now,
      },
      sessionId,
    );
    return this.requireState(sessionId);
  }

  revealQuestion(sessionId: string): SessionState {
    const state = this.requireState(sessionId);
    if (state.phase !== 'QUESTION') throw new ConflictError('No hay pregunta activa');
    this.consensus.append(
      'QUESTION_REVEALED',
      { questionIndex: state.currentQuestionIndex },
      sessionId,
    );
    return this.requireState(sessionId);
  }

  endSession(sessionId: string): SessionState {
    const state = this.requireState(sessionId);
    if (state.phase === 'ENDED') return state;
    this.consensus.append('SESSION_ENDED', { endedAt: this.clock.now() }, sessionId);
    return this.requireState(sessionId);
  }

  /**
   * Avanza automáticamente las preguntas cuyo tiempo terminó.
   * Lo invoca el scheduler solo en el nodo líder; es idempotente porque
   * tras avanzar la sesión queda en la siguiente pregunta o finalizada.
   */
  advanceExpiredQuestions(now = this.clock.now()): string[] {
    const advanced: string[] = [];

    for (const state of this.projection.list()) {
      if (state.phase !== 'QUESTION' || state.questionEndsAt === null) continue;
      if (now < state.questionEndsAt + ANSWER_GRACE_MS) continue;

      const nextIndex = state.currentQuestionIndex + 1;
      if (nextIndex < state.quiz.questions.length) {
        this.startQuestion(state.id, nextIndex);
      } else {
        this.endSession(state.id);
      }
      advanced.push(state.id);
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
