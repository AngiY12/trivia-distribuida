import type {
  ClusterInfo,
  ClusterRole,
  FailoverLogEntry,
  ResumeResponse,
} from '../../domain/models';
import type { LocalStateStore, QuizGateway } from '../ports';
import { GatewayError } from '../errors';
import type { FlushResult, SyncOutboxUC } from './SyncOutboxUC';

export interface FailoverRecoveryOptions {
  checkIntervalMs?: number;
  failureThreshold?: number;
  realtimeFailureWindowMs?: number;
}

export interface NodeHealthSnapshot {
  index: number;
  id: string;
  baseUrl: string;
  online: boolean;
  role: ClusterRole | 'unknown';
  term: number | null;
  lastSeq: number | null;
  error: string | null;
}

export interface RuntimeStatus {
  activeNodeId: string;
  activeNodeIndex: number;
  nodeId: string;
  online: boolean;
  role: ClusterRole | 'unknown';
  term: number;
  lastSeq: number;
  lastPingAt: number;
  lastHealthCheckAt: number;
  lastRefreshAt: number;
  healthFailures: number;
  healthFailureThreshold: number;
  healthCheckIntervalMs: number;
  lastHealthError: string | null;
  failovers: number;
  journalMode: string | null;
  uptimeMs: number | null;
  events: number | null;
  peerId: string | null;
  peerUrl: string | null;
  peerRole: ClusterRole | null;
  peerTerm: number | null;
  peerLastSeq: number | null;
  peerMsSinceHeartbeat: number | null;
  nodes: NodeHealthSnapshot[];
}

export interface ManualFailoverResult {
  switched: boolean;
  fromNodeId: string;
  toNodeId: string | null;
  toBaseUrl: string | null;
  targetRole: ClusterRole | 'unknown';
  reason: string;
  message: string;
  at: number;
}

export interface FailoverHandlers {
  onRuntime: (status: RuntimeStatus) => void;
  onResumed: (resume: ResumeResponse) => void;
  onLog: (entry: FailoverLogEntry) => void;
  onHealthWarning?: (message: string) => void;
  onHealthRecovered?: (message: string) => void;
  onOutboxFlushed?: (sent: number) => void;
}

interface NodeProbe {
  index: number;
  health: ClusterInfo;
}

/**
 * Ciclo de health-check configurable (1 s por defecto) contra el nodo activo.
 * Solo conmuta tras varios fallos consecutivos para tolerar picos de latencia,
 * salvo que el peer ya se declare activo (ahí la conmutación es segura).
 *
 * Al confirmar una caída:
 *  1. Busca el otro nodo (prefiere uno con rol activo).
 *  2. Conmuta el gateway directamente al nuevo endpoint (sin proxy).
 *  3. Envía RESUME_SESSION(lastReceivedSeq) y aplica los eventos faltantes.
 *  4. Reintenta la cola outbox.
 */
export class FailoverRecoveryUC {
  private timer: number | null = null;
  private handlers: FailoverHandlers | null = null;
  private status: RuntimeStatus;
  private checking = false;
  private outboxNextAttemptAt = 0;
  private outboxBackoffMs = 0;
  private manualTargetIndex: number | null = null;
  private healthFailures = 0;
  private lastRealtimeFailureAt = 0;
  private lastRealtimeFailureReason: string | null = null;
  private readonly checkIntervalMs: number;
  private readonly failureThreshold: number;
  private readonly realtimeFailureWindowMs: number;

  constructor(
    private readonly gateway: QuizGateway,
    private readonly local: LocalStateStore,
    private readonly syncOutbox: SyncOutboxUC,
    options: FailoverRecoveryOptions = {},
  ) {
    this.checkIntervalMs = Math.max(500, options.checkIntervalMs ?? 2000);
    this.failureThreshold = Math.max(
      1,
      Math.floor(options.failureThreshold ?? 3),
    );
    this.realtimeFailureWindowMs = Math.max(
      1000,
      options.realtimeFailureWindowMs ?? 30000,
    );

    const state = local.load();
    this.status = {
      activeNodeId: gateway.nodeIdAt(state.activeNodeIndex),
      activeNodeIndex: state.activeNodeIndex,
      nodeId: gateway.nodeIdAt(state.activeNodeIndex),
      online: false,
      role: 'unknown',
      term: 0,
      lastSeq: state.lastReceivedSeq,
      lastPingAt: 0,
      lastHealthCheckAt: 0,
      lastRefreshAt: 0,
      healthFailures: 0,
      healthFailureThreshold: this.failureThreshold,
      healthCheckIntervalMs: this.checkIntervalMs,
      lastHealthError: null,
      failovers: state.failovers.length,
      journalMode: null,
      uptimeMs: null,
      events: null,
      peerId: null,
      peerUrl: null,
      peerRole: null,
      peerTerm: null,
      peerLastSeq: null,
      peerMsSinceHeartbeat: null,
      nodes: Array.from({ length: gateway.nodeCount() }, (_, index) => ({
        index,
        id: gateway.nodeIdAt(index),
        baseUrl: gateway.baseUrlAt(index),
        online: false,
        role: 'unknown',
        term: null,
        lastSeq: null,
        error: null,
      })),
    };
  }

  start(handlers: FailoverHandlers): void {
    this.handlers = handlers;
    handlers.onRuntime(this.status);
    void this.pingAndRecover();
    if (this.timer === null) {
      this.timer = window.setInterval(
        () => void this.pingAndRecover(),
        this.checkIntervalMs,
      );
    }
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  restart(): void {
    this.stop();
    this.checking = false;
    this.outboxBackoffMs = 0;
    this.outboxNextAttemptAt = 0;
    this.manualTargetIndex = null;
    this.healthFailures = 0;
    this.lastRealtimeFailureAt = 0;
    this.lastRealtimeFailureReason = null;
    this.update({
      online: false,
      lastPingAt: 0,
      lastHealthCheckAt: 0,
      healthFailures: 0,
      lastHealthError: null,
    });
    if (this.handlers) {
      this.start(this.handlers);
    }
  }

  getStatus(): RuntimeStatus {
    return this.status;
  }

  /**
   * Registra el último fallo del WebSocket para adjuntarlo al motivo exacto
   * del próximo health-check fallido, sin conmutar por sí solo.
   */
  noteRealtimeFailure(reason: string): void {
    this.lastRealtimeFailureAt = Date.now();
    this.lastRealtimeFailureReason = reason;
  }

  noteRealtimeRecovered(): void {
    this.lastRealtimeFailureAt = 0;
    this.lastRealtimeFailureReason = null;
  }

  /**
   * Consulta en vivo la salud de todos los nodos configurados.
   * Actualiza la tabla de diagnóstico y la marca de tiempo del refresco.
   */
  async refreshCluster(): Promise<NodeHealthSnapshot[]> {
    interface ProbeSnapshot extends NodeHealthSnapshot {
      health?: ClusterInfo;
    }

    const activeIndex = this.gateway.getActiveNodeIndex();
    const probes = await Promise.all<ProbeSnapshot>(
      this.status.nodes.map(async (node) => {
        try {
          const health = await this.gateway.healthAt(node.index);
          return {
            index: node.index,
            id: node.id,
            baseUrl: node.baseUrl,
            online: true,
            role: health.role,
            term: health.term,
            lastSeq: health.lastSeq,
            error: null,
            health,
          };
        } catch (error) {
          return {
            index: node.index,
            id: node.id,
            baseUrl: node.baseUrl,
            online: false,
            role: 'unknown',
            term: null,
            lastSeq: null,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );

    const activeProbe = probes.find((probe) => probe.index === activeIndex);
    if (activeProbe?.health) {
      this.applyHealth(activeProbe.health);
    } else {
      this.update({
        online: false,
        lastHealthCheckAt: Date.now(),
        lastHealthError: activeProbe?.error ?? 'sin respuesta del nodo activo',
      });
    }

    const nodes: NodeHealthSnapshot[] = probes.map(
      ({ health: _health, ...snapshot }) => snapshot,
    );
    this.update({ lastRefreshAt: Date.now(), nodes });
    return nodes;
  }

  setLastSeq(seq: number): void {
    if (seq > this.status.lastSeq) {
      this.update({ lastSeq: seq });
    }
    const state = this.local.load();
    if (seq > state.lastReceivedSeq) {
      this.local.save({ lastReceivedSeq: seq });
    }
  }

  async forceFailover(reason: string): Promise<boolean> {
    return this.recover(reason);
  }

  /**
   * Failover manual explícito: siempre intenta conmutar al siguiente nodo
   * disponible, sin quedarse en el nodo actual aunque responda el ping.
   */
  async forceManualFailover(reason: string): Promise<ManualFailoverResult> {
    const fromIndex = this.gateway.getActiveNodeIndex();
    const fromNodeId = this.gateway.getActiveNodeId();
    const order = this.nodeOrder(fromIndex);

    let target = await this.findActiveNode(order);
    if (!target) target = await this.findHealthyNode(order);

    if (!target) {
      this.manualTargetIndex = null;
      this.update({ online: false });
      return {
        switched: false,
        fromNodeId,
        toNodeId: null,
        toBaseUrl: null,
        targetRole: 'unknown',
        reason,
        message: `No hay otro nodo disponible; se mantiene ${fromNodeId}`,
        at: Date.now(),
      };
    }

    // Se fija antes de reconectar para que un ping concurrente no revierta la
    // elección manual hacia el nodo activo mientras `resume` aún está en curso.
    await this.switchTo(target.index, target.health, reason, fromNodeId, true);
    const toNodeId = this.gateway.nodeIdAt(target.index);
    const role = target.health.role;

    return {
      switched: this.gateway.getActiveNodeIndex() === target.index,
      fromNodeId,
      toNodeId,
      toBaseUrl: this.gateway.baseUrlAt(target.index),
      targetRole: role,
      reason,
      message:
        role === 'active'
          ? `Conmutado de ${fromNodeId} a ${toNodeId}`
          : `Conmutado de ${fromNodeId} a ${toNodeId} (nodo pasivo)`,
      at: Date.now(),
    };
  }

  async pingAndRecover(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const checkedAt = Date.now();
      let health: ClusterInfo | null = null;
      let healthError: unknown = null;
      try {
        health = await this.gateway.health();
      } catch (error) {
        healthError = error;
      }

      if (health) {
        this.applyHealth(health);

        if (
          health.role === 'passive' &&
          this.manualTargetIndex !== this.gateway.getActiveNodeIndex()
        ) {
          const order = this.nodeOrder(this.gateway.getActiveNodeIndex());
          const active = await this.findActiveNode(order);
          if (active) {
            await this.switchTo(
              active.index,
              active.health,
              'El nodo conectado respondió pasivo; se detectó un nodo activo',
            );
          }
        }
      } else {
        await this.handleHealthFailure(healthError, checkedAt);
      }

      try {
        if (this.status.online && Date.now() >= this.outboxNextAttemptAt) {
          const flushed = await this.syncOutbox.flush();
          if (flushed.sent > 0) this.handlers?.onOutboxFlushed?.(flushed.sent);
          this.registerOutboxResult(flushed);
          if (
            flushed.remaining > 0 &&
            this.status.role === 'passive' &&
            this.manualTargetIndex !== null
          ) {
            this.manualTargetIndex = null;
            await this.recover(
              'Hay respuestas pendientes que requieren el nodo activo',
            );
          }
        }
      } catch {
        this.scheduleOutboxRetry();
      }
    } finally {
      this.checking = false;
    }
  }

  private async handleHealthFailure(
    error: unknown,
    checkedAt: number,
  ): Promise<void> {
    this.healthFailures = Math.min(
      this.failureThreshold,
      this.healthFailures + 1,
    );
    const nodeId = this.gateway.getActiveNodeId();
    const detail = this.describeHealthError(error, nodeId);
    const attempt = `${this.healthFailures}/${this.failureThreshold} fallos consecutivos`;
    const reason = this.withRealtimeContext(`${detail} (${attempt})`);

    this.update({
      online: false,
      lastHealthCheckAt: checkedAt,
      healthFailures: this.healthFailures,
      lastHealthError: reason,
    });

    // Si el peer ya se promovió, no tiene sentido esperar al umbral completo:
    // conmutar hacia un nodo que se declara activo es seguro y acelera el
    // failover sin reaccionar a un simple pico de latencia del nodo actual.
    const activePeer = await this.findActiveNode(
      this.nodeOrder(this.gateway.getActiveNodeIndex()),
    );
    if (activePeer) {
      this.handlers?.onHealthWarning?.(
        `${activePeer.health.nodeId} ya está activo; conmutando sin esperar más fallos`,
      );
      await this.switchTo(
        activePeer.index,
        activePeer.health,
        `Health-check: ${reason}; ${activePeer.health.nodeId} ya estaba activo`,
      );
      return;
    }

    if (this.healthFailures < this.failureThreshold) {
      this.handlers?.onHealthWarning?.(
        `Health-check ${nodeId}: ${reason}; sin failover todavía`,
      );
      return;
    }

    this.handlers?.onHealthWarning?.(
      `Health-check ${nodeId}: límite de ${this.failureThreshold} fallos alcanzado; evaluando failover`,
    );
    const recovered = await this.recover(`Health-check: ${reason}`);
    if (!recovered) {
      this.handlers?.onHealthWarning?.(
        `No hay otro nodo disponible; se mantiene ${nodeId} y se reintentará`,
      );
    }
  }

  private describeHealthError(error: unknown, nodeId: string): string {
    if (error instanceof GatewayError) {
      if (error.code === 'TIMEOUT') {
        return `timeout de health-check en ${nodeId}`;
      }
      if (error.code === 'NETWORK_ERROR') {
        return `error de red al consultar ${nodeId}`;
      }
      return `error HTTP ${error.status || error.code} al consultar ${nodeId}`;
    }
    if (error instanceof Error) {
      return `error de health-check en ${nodeId}: ${error.message}`;
    }
    return `error de health-check en ${nodeId}`;
  }

  private withRealtimeContext(reason: string): string {
    if (
      !this.lastRealtimeFailureReason ||
      Date.now() - this.lastRealtimeFailureAt > this.realtimeFailureWindowMs
    ) {
      return reason;
    }
    const elapsed = Date.now() - this.lastRealtimeFailureAt;
    return `${reason}; WebSocket: ${this.lastRealtimeFailureReason} (hace ${elapsed} ms)`;
  }

  private registerOutboxResult(result: FlushResult): void {
    if (result.remaining === 0 || result.sent > 0) {
      this.outboxBackoffMs = 0;
      this.outboxNextAttemptAt = 0;
      return;
    }
    this.scheduleOutboxRetry();
  }

  private scheduleOutboxRetry(): void {
    this.outboxBackoffMs =
      this.outboxBackoffMs > 0
        ? Math.min(15000, this.outboxBackoffMs * 2)
        : 3000;
    this.outboxNextAttemptAt = Date.now() + this.outboxBackoffMs;
  }

  private async recover(reason: string): Promise<boolean> {
    const fromIndex = this.gateway.getActiveNodeIndex();
    const fromId = this.gateway.getActiveNodeId();
    // Se incluye el nodo actual primero: si el fallo de ping fue transitorio,
    // no se provoca un failover innecesario hacia un nodo pasivo.
    const order = [fromIndex, ...this.nodeOrder(fromIndex)];

    let target = await this.findActiveNode(order);
    if (!target) target = await this.findHealthyNode(order);

    if (!target) {
      this.update({ online: false });
      return false;
    }

    if (target.index === fromIndex) {
      this.applyHealth(target.health);
      return true;
    }

    await this.switchTo(target.index, target.health, reason, fromId);
    return true;
  }

  private async switchTo(
    index: number,
    health: ClusterInfo,
    reason: string,
    fromId?: string,
    manualTarget = false,
  ): Promise<void> {
    const from = fromId ?? this.gateway.getActiveNodeId();
    const to = this.gateway.nodeIdAt(index);

    this.manualTargetIndex = manualTarget ? index : null;
    this.gateway.setActiveNodeIndex(index);
    const state = this.local.load();
    const entry: FailoverLogEntry = { at: Date.now(), from, to, reason };
    const failovers = [...state.failovers, entry].slice(-50);
    this.local.save({ activeNodeIndex: index, failovers });

    this.handlers?.onLog(entry);
    this.update({
      activeNodeId: to,
      activeNodeIndex: index,
      failovers: failovers.length,
    });
    // La conmutación ya resuelve el problema; no se registra como "recuperado".
    this.healthFailures = 0;
    this.applyHealth(health);

    await this.resume();
  }

  private async resume(): Promise<void> {
    const state = this.local.load();
    const sessionId = state.player?.sessionId ?? state.host?.sessionId;
    if (!sessionId) return;

    try {
      const resume = await this.gateway.resumeSession(sessionId, state.lastReceivedSeq);
      this.local.save({ lastReceivedSeq: resume.lastSeq });
      this.update({
        lastSeq: Math.max(this.status.lastSeq, resume.lastSeq),
        role: resume.role,
        term: resume.term,
      });
      this.handlers?.onResumed(resume);
    } catch {
      // El nodo aún no está listo; el siguiente ciclo reintenta.
    }
  }

  private nodeOrder(fromIndex: number): number[] {
    const count = this.gateway.nodeCount();
    const order: number[] = [];
    for (let step = 1; step <= count; step += 1) {
      const index = (fromIndex + step) % count;
      if (index !== fromIndex) order.push(index);
    }
    return order;
  }

  private async findActiveNode(order: number[]): Promise<NodeProbe | null> {
    for (const index of order) {
      try {
        const health = await this.gateway.healthAt(index);
        if (health.role === 'active') return { index, health };
      } catch {
        // Nodo inalcanzable.
      }
    }
    return null;
  }

  private async findHealthyNode(order: number[]): Promise<NodeProbe | null> {
    for (const index of order) {
      try {
        const health = await this.gateway.healthAt(index);
        return { index, health };
      } catch {
        // Nodo inalcanzable.
      }
    }
    return null;
  }

  private applyHealth(health: ClusterInfo): void {
    const peer = health.peerState ?? null;
    const activeNodeIndex = this.gateway.getActiveNodeIndex();
    const previousFailures = this.healthFailures;
    this.healthFailures = 0;
    const nodes = this.status.nodes.map((node) =>
      node.index === activeNodeIndex
        ? {
            ...node,
            id: health.nodeId,
            online: true,
            role: health.role,
            term: health.term,
            lastSeq: health.lastSeq,
            error: null,
          }
        : node,
    );

    this.update({
      online: true,
      role: health.role,
      term: health.term,
      lastSeq: Math.max(this.status.lastSeq, health.lastSeq),
      lastPingAt: Date.now(),
      lastHealthCheckAt: Date.now(),
      healthFailures: 0,
      lastHealthError: null,
      activeNodeId: this.gateway.getActiveNodeId(),
      activeNodeIndex,
      nodeId: health.nodeId,
      journalMode: health.journalMode ?? null,
      uptimeMs: health.uptimeMs ?? null,
      events: health.events ?? null,
      peerId: health.peerId ?? null,
      peerUrl: health.peerUrl ?? null,
      peerRole: peer?.role ?? null,
      peerTerm: peer?.term ?? null,
      peerLastSeq: peer?.lastSeq ?? null,
      peerMsSinceHeartbeat: health.msSincePeerHeartbeat ?? null,
      nodes,
    });

    if (previousFailures > 0) {
      this.handlers?.onHealthRecovered?.(
        `Health-check recuperado en ${health.nodeId}; failover cancelado tras ${previousFailures} fallo(s)`,
      );
    }
  }

  private update(patch: Partial<RuntimeStatus>): void {
    const previous = this.status;
    const next = { ...previous, ...patch };
    this.status = next;

    const changed =
      previous.activeNodeId !== next.activeNodeId ||
      previous.activeNodeIndex !== next.activeNodeIndex ||
      previous.nodeId !== next.nodeId ||
      previous.online !== next.online ||
      previous.role !== next.role ||
      previous.term !== next.term ||
      previous.lastSeq !== next.lastSeq ||
      previous.lastPingAt !== next.lastPingAt ||
      previous.lastHealthCheckAt !== next.lastHealthCheckAt ||
      previous.lastRefreshAt !== next.lastRefreshAt ||
      previous.healthFailures !== next.healthFailures ||
      previous.healthFailureThreshold !== next.healthFailureThreshold ||
      previous.healthCheckIntervalMs !== next.healthCheckIntervalMs ||
      previous.lastHealthError !== next.lastHealthError ||
      previous.failovers !== next.failovers ||
      previous.journalMode !== next.journalMode ||
      previous.uptimeMs !== next.uptimeMs ||
      previous.events !== next.events ||
      previous.peerId !== next.peerId ||
      previous.peerUrl !== next.peerUrl ||
      previous.peerRole !== next.peerRole ||
      previous.peerTerm !== next.peerTerm ||
      previous.peerLastSeq !== next.peerLastSeq ||
      previous.peerMsSinceHeartbeat !== next.peerMsSinceHeartbeat ||
      previous.nodes !== next.nodes;

    if (changed) this.handlers?.onRuntime(next);
  }
}
