import type {
  ClusterInfo,
  QuizModel,
  ResumeResponse,
  SessionModel,
  SubmitAnswerResponse,
} from '../../domain/models';
import type {
  CreateQuizInput,
  NodeEndpoint,
  QuizGateway,
  SubmitAnswerGatewayInput,
} from '../../application/ports';
import { GatewayError } from '../../application/errors';

interface RequestOptions {
  index?: number;
  timeoutMs?: number;
}

export interface HttpQuizGatewayOptions {
  requestTimeoutMs?: number;
  healthTimeoutMs?: number;
}

export class HttpQuizGateway implements QuizGateway {
  private activeIndex = 0;
  private readonly requestTimeoutMs: number;
  private readonly healthTimeoutMs: number;

  constructor(
    private readonly nodes: NodeEndpoint[],
    options: HttpQuizGatewayOptions = {},
  ) {
    if (nodes.length === 0) throw new Error('Se requiere al menos un nodo');
    this.requestTimeoutMs = options.requestTimeoutMs ?? 4000;
    this.healthTimeoutMs = options.healthTimeoutMs ?? 2500;
  }

  listQuizzes(): Promise<QuizModel[]> {
    return this.request<{ quizzes: QuizModel[] }>('/api/quizzes', { method: 'GET' }).then(
      (body) => body.quizzes,
    );
  }

  createQuiz(input: CreateQuizInput): Promise<QuizModel> {
    return this.request<{ quiz: QuizModel }>('/api/quizzes', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((body) => body.quiz);
  }

  createSession(quizId: string): Promise<{ sessionId: string; pin: string; quiz: QuizModel }> {
    return this.request('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ quizId }),
    });
  }

  joinSession(
    pin: string,
    name: string,
  ): Promise<{ sessionId: string; playerId: string; pin: string }> {
    return this.request('/api/sessions/join', {
      method: 'POST',
      body: JSON.stringify({ pin, name }),
    });
  }

  getSession(sessionId: string): Promise<SessionModel> {
    return this.request<{ state: SessionModel }>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'GET' },
    ).then((body) => body.state);
  }

  resumeSession(sessionId: string, sinceSeq: number): Promise<ResumeResponse> {
    return this.request<ResumeResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/resume?since=${sinceSeq}`,
      { method: 'GET' },
    );
  }

  startQuestion(sessionId: string, index?: number): Promise<SessionModel> {
    return this.request<{ state: SessionModel }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/start`,
      {
        method: 'POST',
        body: JSON.stringify(index === undefined ? {} : { index }),
      },
    ).then((body) => body.state);
  }

  endSession(sessionId: string): Promise<SessionModel> {
    return this.request<{ state: SessionModel }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/end`,
      { method: 'POST', body: '{}' },
    ).then((body) => body.state);
  }

  submitAnswer(input: SubmitAnswerGatewayInput): Promise<SubmitAnswerResponse> {
    return this.request<SubmitAnswerResponse>(
      `/api/sessions/${encodeURIComponent(input.sessionId)}/answers`,
      {
        method: 'POST',
        body: JSON.stringify({
          playerId: input.playerId,
          questionIndex: input.questionIndex,
          optionIndex: input.optionIndex,
          eventId: input.eventId,
          submittedAt: input.submittedAt,
        }),
      },
    );
  }

  health(): Promise<ClusterInfo> {
    return this.healthAt(this.activeIndex);
  }

  healthAt(index: number): Promise<ClusterInfo> {
    return this.request<ClusterInfo>(
      '/health',
      { method: 'GET' },
      { index, timeoutMs: this.healthTimeoutMs },
    );
  }

  getActiveNodeIndex(): number {
    return this.activeIndex;
  }

  getActiveNodeId(): string {
    return this.nodeIdAt(this.activeIndex);
  }

  setActiveNodeIndex(index: number): void {
    if (index >= 0 && index < this.nodes.length) {
      this.activeIndex = index;
    }
  }

  nodeCount(): number {
    return this.nodes.length;
  }

  nodeIdAt(index: number): string {
    return this.nodes[index]?.id ?? 'unknown';
  }

  baseUrlAt(index: number): string {
    return this.nodes[index]?.baseUrl ?? '';
  }

  frontendUrlAt(index: number): string {
    return this.nodes[index]?.frontendUrl ?? '';
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    options: RequestOptions = {},
  ): Promise<T> {
    const index = options.index ?? this.activeIndex;
    const node = this.nodes[index];
    if (!node) {
      throw new GatewayError(`Nodo ${index} no configurado`, 0, 'NO_NODE');
    }

    let response: Response;
    try {
      response = await fetch(`${node.baseUrl}${path}`, {
        ...init,
        headers: {
          'content-type': 'application/json',
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(options.timeoutMs ?? this.requestTimeoutMs),
      });
    } catch (error) {
      const code = error instanceof DOMException && error.name === 'TimeoutError'
        ? 'TIMEOUT'
        : 'NETWORK_ERROR';
      throw new GatewayError(
        `No se pudo contactar ${node.id}: ${error instanceof Error ? error.message : String(error)}`,
        0,
        code,
      );
    }

    const text = await response.text();
    let body: unknown = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    if (!response.ok) {
      const record = (body ?? {}) as { message?: string; error?: string };
      throw new GatewayError(
        record.message ?? `HTTP ${response.status}`,
        response.status,
        record.error ?? 'HTTP_ERROR',
        body,
      );
    }

    return body as T;
  }
}
