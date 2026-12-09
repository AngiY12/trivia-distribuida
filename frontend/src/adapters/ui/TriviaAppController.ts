import type {
  HostIdentity,
  OutboxItem,
  PlayerIdentity,
  QuizModel,
  ScoreboardEntryModel,
  SessionModel,
  SubmitAnswerResponse,
} from '../../domain/models';
import { buildScoreboard } from '../../domain/scoreboard';
import type {
  CreateQuizInput,
  LocalStateStore,
  OutboxRepository,
  QuizGateway,
  RealtimeClient,
} from '../../application/ports';
import type { ManageQuizClientUC } from '../../application/usecases/ManageQuizClientUC';
import type { JoinAndAnswerUC } from '../../application/usecases/JoinAndAnswerUC';
import type { SyncOutboxUC } from '../../application/usecases/SyncOutboxUC';
import type {
  FailoverRecoveryUC,
  ManualFailoverResult,
  RuntimeStatus,
} from '../../application/usecases/FailoverRecoveryUC';
import { GatewayError } from '../../application/errors';

export type PendingAction =
  | 'create'
  | 'host'
  | 'join'
  | 'start'
  | 'end'
  | 'answer'
  | 'failover'
  | null;

export interface RefreshActionResult {
  at: number;
  online: number;
  total: number;
}

export interface ResetClientResult {
  at: number;
  sessionPreserved: boolean;
}

export interface AppState {
  ready: boolean;
  pendingAction: PendingAction;
  error: string | null;
  quizzes: QuizModel[];
  session: SessionModel | null;
  scoreboard: ScoreboardEntryModel[];
  player: PlayerIdentity | null;
  host: HostIdentity | null;
  runtime: RuntimeStatus;
  outbox: OutboxItem[];
  logs: string[];
  lastAnswer: SubmitAnswerResponse | null;
  serverTimeOffset: number;
  wsConnected: boolean;
  /** Deadline local (epoch ms) para el temporizador, anclado al reloj del servidor. */
  questionDeadlineLocal: number | null;
  questionDurationMs: number | null;
}

export interface ControllerDependencies {
  gateway: QuizGateway;
  manageQuiz: ManageQuizClientUC;
  joinAndAnswer: JoinAndAnswerUC;
  syncOutbox: SyncOutboxUC;
  failover: FailoverRecoveryUC;
  outbox: OutboxRepository;
  local: LocalStateStore;
  realtime: RealtimeClient;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
}

export type StateListener = (state: AppState) => void;

/**
 * Controlador de UI (adaptador de entrada del Smart Client).
 * Orquesta casos de uso, WebSocket, outbox y failover para React.
 */
export class TriviaAppController {
  private state: AppState;
  private readonly listeners = new Set<StateListener>();
  private refreshTimer: number | null = null;
  private wsReconnectTimer: number | null = null;
  private wsReconnectAttempt = 0;
  private refreshingSession = false;
  private refreshQueued = false;
  private initialized = false;

  constructor(private readonly deps: ControllerDependencies) {
    const urlPin = this.urlPin();
    const initial = deps.local.load();
    if (urlPin && initial.player && initial.player.pin !== urlPin) {
      deps.local.save({ player: null, lastReceivedSeq: 0 });
    }

    const local = deps.local.load();
    this.state = {
      ready: false,
      pendingAction: null,
      error: null,
      quizzes: [],
      session: null,
      scoreboard: [],
      player: local.player,
      host: local.host,
      runtime: deps.failover.getStatus(),
      outbox: [],
      logs: [],
      lastAnswer: null,
      serverTimeOffset: 0,
      wsConnected: false,
      questionDeadlineLocal: null,
      questionDurationMs: null,
    };
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const urlPin = this.urlPin();
    const initial = this.deps.local.load();
    if (urlPin && initial.player && initial.player.pin !== urlPin) {
      this.deps.local.save({ player: null, lastReceivedSeq: 0 });
    }

    const local = this.deps.local.load();
    this.deps.gateway.setActiveNodeIndex(local.activeNodeIndex);
    this.set({ ready: true, player: local.player, host: local.host });
    this.log(
      `Smart Client iniciado. Nodo preferido: ${this.deps.gateway.nodeIdAt(local.activeNodeIndex)}`,
    );

    this.deps.failover.start({
      onRuntime: (runtime) => this.set({ runtime }),
      onResumed: (resume) => {
        this.applySession(resume.state, resume.state.serverTime);
        this.deps.local.save({ lastReceivedSeq: resume.lastSeq });
        this.log(
          `RESUME_SESSION en ${resume.nodeId}: seq ${resume.lastSeq}, ${resume.events.length} eventos recuperados`,
        );
        this.connectRealtime();
      },
      onLog: (entry) => {
        this.log(`FAILOVER ${entry.from} -> ${entry.to}: ${entry.reason}`);
      },
      onHealthWarning: (message) => this.log(message),
      onHealthRecovered: (message) => this.log(message),
      onOutboxFlushed: (sent) => {
        this.log(`Outbox: ${sent} respuesta(s) entregada(s) tras la reconexión`);
        void this.refreshOutbox();
        void this.refreshSession();
      },
    });

    await this.refreshQuizzes();
    try {
      await this.deps.outbox.pruneAcked(20);
    } catch {
      // IndexedDB no disponible.
    }
    await this.refreshOutbox();

    const sessionId = local.player?.sessionId ?? local.host?.sessionId;
    if (sessionId) {
      await this.restoreSession(sessionId);
      this.connectRealtime();
    }
  }

  async refreshAll(): Promise<RefreshActionResult> {
    const nodes = await this.deps.failover.refreshCluster();
    await this.refreshQuizzes();
    await this.refreshSession();
    await this.refreshOutbox();
    const at = this.deps.failover.getStatus().lastRefreshAt || Date.now();
    this.log(
      `Refresco manual: ${nodes.filter((node) => node.online).length}/${nodes.length} nodos en línea`,
    );
    return {
      at,
      online: nodes.filter((node) => node.online).length,
      total: nodes.length,
    };
  }

  async createQuiz(input: CreateQuizInput): Promise<QuizModel> {
    if (this.state.pendingAction !== null) {
      throw new Error('Hay una acción en curso');
    }
    this.set({ pendingAction: 'create', error: null });
    try {
      const quiz = await this.withLeaderRetry(() => this.deps.manageQuiz.create(input));
      await this.refreshQuizzes();
      this.log(`Quiz creado: "${quiz.title}" (${quiz.questions.length} preguntas)`);
      return quiz;
    } catch (error) {
      this.set({ error: this.message(error) });
      throw error;
    } finally {
      this.set({ pendingAction: null });
    }
  }

  async hostQuiz(quizId: string): Promise<void> {
    if (this.state.pendingAction !== null) return;
    this.set({ pendingAction: 'host', error: null });
    try {
      const result = await this.withLeaderRetry(() =>
        this.deps.gateway.createSession(quizId),
      );
      const host: HostIdentity = {
        sessionId: result.sessionId,
        pin: result.pin,
        quizTitle: result.quiz.title,
      };
      this.deps.local.save({ host, player: null, lastReceivedSeq: 0 });
      this.set({
        host,
        player: null,
        lastAnswer: null,
        session: null,
        questionDeadlineLocal: null,
        questionDurationMs: null,
      });
      await this.refreshSession();
      this.connectRealtime();
      this.log(`Sesión host creada. PIN ${result.pin}`);
    } catch (error) {
      this.set({ error: this.message(error) });
      throw error;
    } finally {
      this.set({ pendingAction: null });
    }
  }

  async joinSession(pin: string, name: string): Promise<void> {
    if (this.state.pendingAction !== null) return;
    this.set({ pendingAction: 'join', error: null });
    try {
      const result = await this.withLeaderRetry(() =>
        this.deps.joinAndAnswer.join(pin, name),
      );
      const player: PlayerIdentity = {
        playerId: result.playerId,
        name,
        sessionId: result.sessionId,
        pin: result.pin,
      };
      this.deps.local.save({ player, host: null, lastReceivedSeq: 0 });
      this.set({
        player,
        host: null,
        lastAnswer: null,
        session: null,
        questionDeadlineLocal: null,
        questionDurationMs: null,
      });
      await this.refreshSession();
      this.connectRealtime();
      this.log(`Jugador "${name}" unido al PIN ${result.pin}`);
    } catch (error) {
      this.set({ error: this.message(error) });
      throw error;
    } finally {
      this.set({ pendingAction: null });
    }
  }

  async startQuestion(): Promise<void> {
    const sessionId = this.state.host?.sessionId;
    if (!sessionId) return;
    const current = this.state.session;
    const nextIndex =
      current && current.currentQuestionIndex >= 0
        ? current.currentQuestionIndex + 1
        : 0;
    await this.runLeaderAction('start', async () => {
      const session = await this.deps.gateway.startQuestion(sessionId, nextIndex);
      this.applySession(session);
      this.log(
        `Pregunta ${session.currentQuestionIndex + 1} iniciada (${session.quiz.questions.length} total)`,
      );
    });
  }

  async endSession(): Promise<void> {
    const sessionId = this.state.host?.sessionId;
    if (!sessionId) return;
    await this.runLeaderAction('end', async () => {
      const session = await this.deps.gateway.endSession(sessionId);
      this.applySession(session);
      this.log('Sesión finalizada');
    });
  }

  newSession(): void {
    this.disconnectRealtime();
    this.deps.local.save({ host: null });
    this.set({
      host: null,
      session: null,
      scoreboard: [],
      lastAnswer: null,
      questionDeadlineLocal: null,
      questionDurationMs: null,
    });
    void this.refreshQuizzes();
    this.log('Host liberado: elige un quiz para crear una nueva sala');
  }

  async submitAnswer(optionIndex: number): Promise<void> {
    const { player, session } = this.state;
    if (!player || !session) return;
    if (session.currentQuestionIndex < 0) return;
    if (this.state.pendingAction !== null) return;

    this.set({ pendingAction: 'answer', error: null });
    try {
      const result = await this.deps.joinAndAnswer.submitAnswer({
        sessionId: session.id,
        playerId: player.playerId,
        questionIndex: session.currentQuestionIndex,
        optionIndex,
      });

      if (result) {
        this.set({ lastAnswer: result });
        this.log(
          result.duplicate
            ? `Respuesta duplicada ignorada (idempotencia eventId)`
            : `Respuesta aceptada: ${result.points} pts · latencia ${result.latencyMs} ms`,
        );
      } else {
        this.log('Respuesta guardada en outbox PENDING; se enviará tras el failover');
      }

      await this.refreshOutbox();
      await this.refreshSession();
    } catch (error) {
      this.set({ error: this.message(error) });
      this.log(`Respuesta rechazada: ${this.message(error)}`);
    } finally {
      this.set({ pendingAction: null });
    }
  }

  async forceFailover(): Promise<ManualFailoverResult> {
    const at = Date.now();
    if (this.state.pendingAction !== null) {
      return {
        switched: false,
        fromNodeId: this.state.runtime.activeNodeId,
        toNodeId: null,
        toBaseUrl: null,
        targetRole: 'unknown',
        reason: 'Manual: failover solicitado desde Diagnóstico',
        message: 'Hay otra acción en curso; espera y vuelve a intentar.',
        at,
      };
    }

    this.set({ pendingAction: 'failover', error: null });
    try {
      const result = await this.deps.failover.forceManualFailover(
        'Manual: failover solicitado desde Diagnóstico',
      );

      if (result.switched) {
        this.connectRealtime();
        await this.refreshSession();
        await this.refreshOutbox();
        this.log(result.message);
      } else {
        this.set({ error: result.message });
        this.log(`Failover manual fallido: ${result.message}`);
      }
      return result;
    } catch (error) {
      const message = this.message(error);
      this.set({ error: message });
      this.log(`Failover manual fallido: ${message}`);
      return {
        switched: false,
        fromNodeId: this.state.runtime.activeNodeId,
        toNodeId: null,
        toBaseUrl: null,
        targetRole: 'unknown',
        reason: 'Manual: failover solicitado desde Diagnóstico',
        message,
        at: Date.now(),
      };
    } finally {
      this.set({ pendingAction: null });
    }
  }

  async resetClient(): Promise<ResetClientResult> {
    this.disconnectRealtime();
    this.deps.failover.restart();
    await this.refreshSession();
    this.connectRealtime();
    await this.refreshOutbox();

    const local = this.deps.local.load();
    const sessionPreserved = Boolean(local.player || local.host);
    this.set({ error: null });
    const at = Date.now();
    this.log(
      sessionPreserved
        ? 'Cliente reiniciado: enlace reabierto y partida/puntajes conservados'
        : 'Cliente reiniciado: enlace reabierto sin sesión activa',
    );
    return { at, sessionPreserved };
  }

  clearError(): void {
    this.set({ error: null });
  }

  serverNow(): number {
    return Date.now() + this.state.serverTimeOffset;
  }

  getFailoverLog(): import('../../domain/models').FailoverLogEntry[] {
    return this.deps.local.load().failovers;
  }

  getNodes(): Array<{
    id: string;
    baseUrl: string;
    frontendUrl: string;
    active: boolean;
  }> {
    return Array.from({ length: this.deps.gateway.nodeCount() }, (_, index) => ({
      id: this.deps.gateway.nodeIdAt(index),
      baseUrl: this.deps.gateway.baseUrlAt(index),
      frontendUrl: this.deps.gateway.frontendUrlAt(index),
      active: index === this.deps.gateway.getActiveNodeIndex(),
    }));
  }

  getActiveFrontendUrl(): string {
    return this.deps.gateway.frontendUrlAt(
      this.deps.gateway.getActiveNodeIndex(),
    );
  }

  private async runLeaderAction(
    action: 'start' | 'end',
    fn: () => Promise<void>,
  ): Promise<void> {
    if (this.state.pendingAction !== null) return;
    this.set({ pendingAction: action, error: null });
    try {
      await this.withLeaderRetry(fn);
    } catch (error) {
      this.set({ error: this.message(error) });
    } finally {
      this.set({ pendingAction: null });
    }
  }

  private async withLeaderRetry<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof GatewayError && error.code === 'NOT_LEADER') {
        this.log('Escritura rechazada por nodo pasivo (NOT_LEADER); ejecutando failover...');
        await this.deps.failover.forceFailover(
          'NOT_LEADER: escritura rechazada por nodo pasivo',
        );
        this.connectRealtime();
        return action();
      }
      throw error;
    }
  }

  private async restoreSession(sessionId: string): Promise<void> {
    try {
      const session = await this.deps.gateway.getSession(sessionId);
      this.applySession(session);
      this.log(`Sesión restaurada desde localStorage (${sessionId.slice(0, 8)}...)`);
    } catch {
      this.log('No se pudo restaurar la sesión; el monitor de failover reintentará');
    }
  }

  private async refreshQuizzes(): Promise<void> {
    try {
      const quizzes = await this.deps.manageQuiz.list();
      this.set({ quizzes });
    } catch {
      // El nodo puede estar caído; el monitor lo resolverá.
    }
  }

  private async refreshSession(): Promise<void> {
    const sessionId = this.sessionId();
    if (!sessionId) return;
    if (this.refreshingSession) {
      this.refreshQueued = true;
      return;
    }

    this.refreshingSession = true;
    try {
      const session = await this.deps.gateway.getSession(sessionId);
      this.applySession(session);
    } catch {
      // Se reintenta por polling/WS.
    } finally {
      this.refreshingSession = false;
      if (this.refreshQueued) {
        this.refreshQueued = false;
        void this.refreshSession();
      }
    }
  }

  private async refreshOutbox(): Promise<void> {
    try {
      const outbox = await this.deps.outbox.all();
      this.set({ outbox });
    } catch {
      // IndexedDB no disponible.
    }
  }

  private applySession(session: SessionModel, serverTimeHint?: number): void {
    const serverTime = serverTimeHint ?? session.serverTime ?? this.serverNow();
    const question = session.quiz.questions[session.currentQuestionIndex];
    const startedAt =
      typeof session.questionStartedAt === 'number' &&
      Number.isFinite(session.questionStartedAt)
        ? session.questionStartedAt
        : null;
    const configuredMs =
      question &&
      typeof question.timeLimitMs === 'number' &&
      Number.isFinite(question.timeLimitMs) &&
      question.timeLimitMs > 0
        ? question.timeLimitMs
        : 20000;

    let questionEndsAt = session.questionEndsAt;
    let questionDeadlineLocal: number | null = null;
    let questionDurationMs: number | null = null;

    if (session.phase === 'QUESTION' && session.currentQuestionIndex >= 0) {
      const validEndsAt =
        typeof questionEndsAt === 'number' && Number.isFinite(questionEndsAt)
          ? questionEndsAt
          : null;
      questionEndsAt = validEndsAt ?? (startedAt ?? serverTime) + configuredMs;
      questionDurationMs =
        startedAt !== null ? Math.max(1, questionEndsAt - startedAt) : configuredMs;
      questionDeadlineLocal = Date.now() + Math.max(0, questionEndsAt - serverTime);
    }

    const normalized: SessionModel = {
      ...session,
      questionEndsAt,
      serverTime,
    };
    const questionChanged =
      !this.state.session ||
      this.state.session.id !== session.id ||
      this.state.session.currentQuestionIndex !== session.currentQuestionIndex;

    this.set({
      session: normalized,
      scoreboard: buildScoreboard(normalized),
      questionDeadlineLocal,
      questionDurationMs,
      lastAnswer: questionChanged ? null : this.state.lastAnswer,
    });
  }

  private sessionId(): string | null {
    return this.state.player?.sessionId ?? this.state.host?.sessionId ?? null;
  }

  private connectRealtime(): void {
    if (this.wsReconnectTimer !== null) {
      window.clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }

    const local = this.deps.local.load();
    const sessionId = local.player?.sessionId ?? local.host?.sessionId ?? null;
    if (!sessionId) {
      this.deps.realtime.disconnect();
      this.set({ wsConnected: false });
      return;
    }

    const baseUrl = this.deps.gateway.baseUrlAt(this.deps.gateway.getActiveNodeIndex());

    this.deps.realtime.connect(baseUrl, sessionId, local.lastReceivedSeq, {
      onOpen: () => {
        this.wsReconnectAttempt = 0;
        this.set({ wsConnected: true });
        this.deps.failover.noteRealtimeRecovered();
        this.log(`WebSocket conectado a ${this.deps.gateway.getActiveNodeId()}`);
      },
      onClose: (info) => {
        const detail = info
          ? `${info.reason}${info.code ? `, código ${info.code}` : ''}`
          : 'sin detalle';
        this.deps.failover.noteRealtimeFailure(detail);
        this.set({ wsConnected: false });
        this.log(
          `WebSocket desconectado (${detail}); se valida el health-check antes de conmutar`,
        );
        this.scheduleRealtimeReconnect();
        void this.deps.failover.pingAndRecover();
      },
      onHello: (hello) => {
        this.set({ serverTimeOffset: hello.serverTime - Date.now() });
        this.deps.failover.setLastSeq(hello.lastSeq);
      },
      onSnapshot: (session, lastSeq, serverTime) => {
        this.applySession(session, serverTime);
        this.deps.failover.setLastSeq(lastSeq);
      },
      onEvents: (events) => {
        let maxSeq = 0;
        for (const event of events) maxSeq = Math.max(maxSeq, event.seq);
        if (maxSeq > 0) this.deps.failover.setLastSeq(maxSeq);
        this.scheduleRefresh();
      },
      onEvent: (event) => {
        this.deps.failover.setLastSeq(event.seq);
        this.scheduleRefresh();
      },
      onPong: (pong) => {
        this.set({ serverTimeOffset: pong.serverTime - Date.now() });
        this.deps.failover.setLastSeq(pong.lastSeq);
      },
    });
  }

  private scheduleRealtimeReconnect(): void {
    if (this.wsReconnectTimer !== null || !this.sessionId()) return;
    const baseDelayMs = Math.max(100, this.deps.reconnectBaseDelayMs ?? 500);
    const maxDelayMs = Math.max(
      baseDelayMs,
      this.deps.reconnectMaxDelayMs ?? 5000,
    );
    const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** this.wsReconnectAttempt);
    this.wsReconnectAttempt = Math.min(this.wsReconnectAttempt + 1, 6);
    this.wsReconnectTimer = window.setTimeout(() => {
      this.wsReconnectTimer = null;
      this.connectRealtime();
    }, delay);
  }

  private disconnectRealtime(): void {
    if (this.wsReconnectTimer !== null) {
      window.clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    this.wsReconnectAttempt = 0;
    this.deps.realtime.disconnect();
    this.set({ wsConnected: false });
  }

  private urlPin(): string | null {
    try {
      const raw = new URLSearchParams(window.location.search).get('pin') ?? '';
      const pin = raw.replace(/\D/g, '').slice(0, 6);
      return pin.length > 0 ? pin : null;
    } catch {
      return null;
    }
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      void this.refreshSession();
    }, 150);
  }

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private log(message: string): void {
    const line = `[${new Date().toLocaleTimeString()}] ${message}`;
    this.set({ logs: [line, ...this.state.logs].slice(0, 80) });
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
