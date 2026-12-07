/**
 * DTOs JSON planos compartidos entre microservicios lógicos.
 * No contienen entidades de dominio, repositorios ni lógica de negocio.
 */

export type ClusterRoleDto = 'active' | 'passive';

export type EventTypeDto =
  | 'QUIZ_CREATED'
  | 'SESSION_CREATED'
  | 'PLAYER_JOINED'
  | 'QUESTION_STARTED'
  | 'ANSWER_SUBMITTED'
  | 'QUESTION_REVEALED'
  | 'SESSION_ENDED';

export interface DomainEventDto<T = Record<string, unknown>> {
  eventId: string;
  seq: number;
  type: EventTypeDto;
  sessionId: string | null;
  payload: T;
  timestamp: number;
  origin: string;
}

export interface QuestionDto {
  id: string;
  text: string;
  options: string[];
  correctOptionIndex: number;
  timeLimitMs: number;
}

export interface QuizDto {
  id: string;
  title: string;
  questions: QuestionDto[];
  createdAt: number;
}

export interface PlayerDto {
  id: string;
  name: string;
  score: number;
  joinedAt: number;
  connected: boolean;
}

export interface AnswerDto {
  eventId: string;
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  submittedAt: number;
  receivedAt: number;
  latencyMs: number;
  isCorrect: boolean;
  points: number;
}

export type SessionPhaseDto = 'LOBBY' | 'QUESTION' | 'REVEAL' | 'ENDED';

export interface SessionStateDto {
  id: string;
  pin: string;
  quiz: QuizDto;
  phase: SessionPhaseDto;
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  players: Record<string, PlayerDto>;
  answers: AnswerDto[];
  createdAt: number;
  endedAt: number | null;
}

export interface HeartbeatDto {
  nodeId: string;
  role: ClusterRoleDto;
  term: number;
  lastSeq: number;
  sentAt: number;
}

export interface PeerStateDto {
  nodeId: string;
  role: ClusterRoleDto;
  term: number;
  lastSeq: number;
}

export interface ElectionTransitionDto {
  roleChanged: boolean;
  promoted: boolean;
  demoted: boolean;
}

export interface ClusterStateDto {
  nodeId: string;
  role: ClusterRoleDto;
  term: number;
  lastSeq: number;
}

export interface QuizCreatedPayload {
  quiz: QuizDto;
}

export interface SessionCreatedPayload {
  sessionId: string;
  pin: string;
  quiz: QuizDto;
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
  serverTime?: number;
}

export interface AnswerSubmittedPayload {
  answer: AnswerDto;
}

export interface QuestionRevealedPayload {
  questionIndex: number;
}

export interface SessionEndedPayload {
  endedAt: number;
}

export interface SyncAppendRequest {
  type: EventTypeDto;
  payload: Record<string, unknown>;
  sessionId: string | null;
  eventId?: string;
}

export interface SyncAppendResponse {
  event: DomainEventDto;
}

export interface SyncEventsSinceRequest {
  seq: number;
  sessionId?: string | null;
}

export interface SyncEventsSinceResponse {
  events: DomainEventDto[];
  lastSeq: number;
}

export interface SyncEventsAllResponse {
  events: DomainEventDto[];
  lastSeq: number;
}

export interface SyncLastSeqResponse {
  lastSeq: number;
}

export interface SyncHasEventRequest {
  eventId: string;
}

export interface SyncHasEventResponse {
  exists: boolean;
}

export interface SyncStateResponse extends ClusterStateDto {}

export interface SyncResetPayload {
  events: DomainEventDto[];
  lastSeq: number;
}

export interface QuizFetchRequest {
  quizId: string;
}

export interface QuizFetchResponse {
  quiz: QuizDto | null;
}

export interface QuizListResponse {
  quizzes: QuizDto[];
}

export interface QuizCreateRequest {
  title: string;
  questions: Array<{
    text: string;
    options: string[];
    correctOptionIndex: number;
    timeLimitMs?: number;
    timeLimitSeconds?: number;
  }>;
}

export interface QuizCreateResponse {
  quiz: QuizDto;
}

export const QUEUE_TOPICS = {
  domainEvents: 'domain.events',
  syncReset: 'sync.reset',
  syncAppend: 'sync.append',
  syncEventsSince: 'sync.events.since',
  syncEventsAll: 'sync.events.all',
  syncLastSeq: 'sync.lastSeq',
  syncHasEvent: 'sync.hasEvent',
  syncState: 'sync.state',
  quizFetch: 'quiz.fetch',
  quizList: 'quiz.list',
  quizCreate: 'quiz.create',
} as const;
