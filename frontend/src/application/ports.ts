import type {
  ClientLocalState,
  ClusterInfo,
  ClusterRole,
  DomainEventModel,
  OutboxItem,
  QuizModel,
  ResumeResponse,
  SessionModel,
  SubmitAnswerResponse,
} from '../domain/models';

export interface NodeEndpoint {
  id: string;
  baseUrl: string;
  frontendUrl: string;
}

export interface CreateQuizInput {
  title: string;
  questions: Array<{
    text: string;
    options: string[];
    correctOptionIndex: number;
    timeLimitMs: number;
  }>;
}

export interface SubmitAnswerGatewayInput {
  sessionId: string;
  playerId: string;
  questionIndex: number;
  optionIndex: number;
  eventId: string;
  submittedAt: number;
}

export interface QuizGateway {
  listQuizzes(): Promise<QuizModel[]>;
  createQuiz(input: CreateQuizInput): Promise<QuizModel>;
  createSession(quizId: string): Promise<{ sessionId: string; pin: string; quiz: QuizModel }>;
  joinSession(pin: string, name: string): Promise<{ sessionId: string; playerId: string; pin: string }>;
  getSession(sessionId: string): Promise<SessionModel>;
  resumeSession(sessionId: string, sinceSeq: number): Promise<ResumeResponse>;
  startQuestion(sessionId: string, index?: number): Promise<SessionModel>;
  endSession(sessionId: string): Promise<SessionModel>;
  submitAnswer(input: SubmitAnswerGatewayInput): Promise<SubmitAnswerResponse>;
  health(): Promise<ClusterInfo>;
  healthAt(index: number): Promise<ClusterInfo>;
  getActiveNodeIndex(): number;
  getActiveNodeId(): string;
  setActiveNodeIndex(index: number): void;
  nodeCount(): number;
  nodeIdAt(index: number): string;
  baseUrlAt(index: number): string;
  frontendUrlAt(index: number): string;
}

export interface OutboxRepository {
  enqueue(item: OutboxItem): Promise<void>;
  all(): Promise<OutboxItem[]>;
  pending(): Promise<OutboxItem[]>;
  markAttempt(eventId: string, nodeId: string, error?: string): Promise<void>;
  markAck(eventId: string): Promise<void>;
  pruneAcked(keep: number): Promise<void>;
  clearAcked(): Promise<void>;
  clear(): Promise<void>;
}

export interface LocalStateStore {
  load(): ClientLocalState;
  save(patch: Partial<ClientLocalState>): void;
  reset(): void;
}

export interface RealtimeHello {
  nodeId: string;
  role: ClusterRole;
  term: number;
  lastSeq: number;
  serverTime: number;
}

export interface RealtimePong {
  serverTime: number;
  lastSeq: number;
  role: ClusterRole;
  term: number;
}

export interface RealtimeCloseInfo {
  code: number;
  reason: string;
  wasClean: boolean;
}

export interface RealtimeHandlers {
  onOpen?: () => void;
  onClose?: (info?: RealtimeCloseInfo) => void;
  onHello?: (hello: RealtimeHello) => void;
  onSnapshot?: (state: SessionModel, lastSeq: number, serverTime?: number) => void;
  onEvents?: (events: DomainEventModel[]) => void;
  onEvent?: (event: DomainEventModel) => void;
  onPong?: (pong: RealtimePong) => void;
}

export interface RealtimeClient {
  connect(
    baseUrl: string,
    sessionId: string | null,
    sinceSeq: number,
    handlers: RealtimeHandlers,
  ): void;
  disconnect(): void;
  ping(): void;
  isConnected(): boolean;
}
