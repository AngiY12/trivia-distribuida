export interface QuestionModel {
  id: string;
  text: string;
  options: string[];
  correctOptionIndex: number;
  timeLimitMs: number;
}

export interface QuizModel {
  id: string;
  title: string;
  questions: QuestionModel[];
  createdAt: number;
}

export type SessionPhase = 'LOBBY' | 'QUESTION' | 'REVEAL' | 'ENDED';

export interface PlayerModel {
  id: string;
  name: string;
  score: number;
  joinedAt: number;
  connected: boolean;
}

export interface AnswerModel {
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

export interface SessionModel {
  id: string;
  pin: string;
  quiz: QuizModel;
  phase: SessionPhase;
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  players: Record<string, PlayerModel>;
  answers: AnswerModel[];
  createdAt: number;
  endedAt: number | null;
  /** Reloj del servidor al construir la vista (para anclar el temporizador). */
  serverTime?: number;
}

export interface DomainEventModel {
  eventId: string;
  seq: number;
  type: string;
  sessionId: string | null;
  payload: Record<string, unknown>;
  timestamp: number;
  origin: string;
}

export interface ScoreboardEntryModel {
  playerId: string;
  name: string;
  score: number;
  rank: number;
  correctAnswers: number;
}

export type ClusterRole = 'active' | 'passive';

export interface ClusterInfo {
  status: string;
  nodeId: string;
  role: ClusterRole;
  term: number;
  lastSeq: number;
  journalMode?: string;
  uptimeMs?: number;
  peerId?: string;
  peerUrl?: string;
  msSincePeerHeartbeat?: number;
  peerState?: {
    nodeId: string;
    role: ClusterRole;
    term: number;
    lastSeq: number;
  } | null;
  events?: number;
  now?: number;
}

export interface ResumeResponse {
  state: SessionModel;
  events: DomainEventModel[];
  lastSeq: number;
  nodeId: string;
  role: ClusterRole;
  term: number;
}

export interface SubmitAnswerResponse {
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

export interface PlayerIdentity {
  playerId: string;
  name: string;
  sessionId: string;
  pin: string;
}

export interface HostIdentity {
  sessionId: string;
  pin: string;
  quizTitle: string;
}

export interface OutboxItem {
  eventId: string;
  type: 'SUBMIT_ANSWER';
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  submittedAt: number;
  status: 'PENDING' | 'ACK';
  createdAt: number;
  attempts?: number;
  lastAttemptAt?: number;
  lastNodeId?: string;
  lastError?: string;
  ackedAt?: number;
}

export interface FailoverLogEntry {
  at: number;
  from: string;
  to: string;
  reason: string;
}

export interface ClientLocalState {
  activeNodeIndex: number;
  lastReceivedSeq: number;
  player: PlayerIdentity | null;
  host: HostIdentity | null;
  failovers: FailoverLogEntry[];
}
