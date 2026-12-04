import type { QuizProps } from '../quiz/Quiz';
import type { AnswerProps } from '../session/Answer';

export type EventType =
  | 'QUIZ_CREATED'
  | 'SESSION_CREATED'
  | 'PLAYER_JOINED'
  | 'QUESTION_STARTED'
  | 'ANSWER_SUBMITTED'
  | 'QUESTION_REVEALED'
  | 'SESSION_ENDED';

export interface DomainEvent<T = Record<string, unknown>> {
  /** Identificador idempotente generado por el emisor. */
  eventId: string;
  /** Secuencia global asignada exclusivamente por el líder. */
  seq: number;
  type: EventType;
  sessionId: string | null;
  payload: T;
  timestamp: number;
  origin: string;
}

export interface QuizCreatedPayload {
  quiz: QuizProps;
}

export interface SessionCreatedPayload {
  sessionId: string;
  pin: string;
  quiz: QuizProps;
  createdAt: number;
}

export interface PlayerJoinedPayload {
  playerId: string;
  name: string;
  joinedAt: number;
}

export interface QuestionStartedPayload {
  questionIndex: number;
  startedAt: number;
  endsAt: number;
}

export interface AnswerSubmittedPayload {
  answer: AnswerProps;
}

export interface QuestionRevealedPayload {
  questionIndex: number;
}

export interface SessionEndedPayload {
  endedAt: number;
}

export interface Heartbeat {
  nodeId: string;
  role: 'active' | 'passive';
  term: number;
  lastSeq: number;
  sentAt: number;
}
