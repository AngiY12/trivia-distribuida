import { StateReconciler } from '../services/StateReconciler';
import type { DomainEvent } from '../events/DomainEvent';
import { Question } from '../quiz/Question';
import type { QuizProps } from '../quiz/Quiz';
import { emptySessionState, type SessionState } from './SessionState';

/**
 * Agregado LiveSession en vivo.
 * Encapsula invariantes de la sesión y aplica eventos a través del
 * StateReconciler. El PIN, el estado y questionEndsAt viven aquí.
 */
export class LiveSession {
  private _state: SessionState;

  constructor(state: SessionState) {
    this._state = state;
  }

  static create(id: string, pin: string, quiz: QuizProps, createdAt: number): LiveSession {
    return new LiveSession(emptySessionState(id, pin, quiz, createdAt));
  }

  static fromState(state: SessionState): LiveSession {
    return new LiveSession(state);
  }

  get id(): string {
    return this._state.id;
  }

  get pin(): string {
    return this._state.pin;
  }

  get state(): SessionState {
    return this._state;
  }

  currentQuestion(): Question | null {
    const index = this._state.currentQuestionIndex;
    if (index < 0 || index >= this._state.quiz.questions.length) return null;
    return Question.fromJSON(this._state.quiz.questions[index]);
  }

  isAcceptingAnswers(now: number, graceMs = 0): boolean {
    if (this._state.phase !== 'QUESTION') return false;
    if (this._state.questionEndsAt === null) return false;
    return now <= this._state.questionEndsAt + graceMs;
  }

  apply(event: DomainEvent): void {
    const next = StateReconciler.apply(this._state, event);
    if (next) this._state = next;
  }

  toJSON(): SessionState {
    return this._state;
  }
}
