import type {
  ClusterInfo,
  ClusterRole,
  FailoverLogEntry,
  ResumeResponse,
} from '../../domain/models';
import type { LocalStateStore, QuizGateway } from '../ports';
import type { FlushResult, SyncOutboxUC } from './SyncOutboxUC';

export interface RuntimeStatus {
  activeNodeId: string;
  activeNodeIndex: number;
  online: boolean;
  role: ClusterRole | 'unknown';
  term: number;
  lastSeq: number;
  lastPingAt: number;
  failovers: number;
}

export interface FailoverHandlers {
  onRuntime: (status: RuntimeStatus) => void;
  onResumed: (resume: ResumeResponse) => void;
  onLog: (entry: FailoverLogEntry) => void;
  onOutboxFlushed?: (sent: number) => void;
}

interface NodeProbe {
  index: number;
  health: ClusterInfo;
}

/**
 * Ciclo Ping/Pong de 1.5 s contra el nodo activo y failover transparente.
 *
 * Al detectar caída:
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

  constructor(
    private readonly gateway: QuizGateway,
    private readonly local: LocalStateStore,
    private readonly syncOutbox: SyncOutboxUC,
  ) {
    const state = local.load();
    this.status = {
      activeNodeId: gateway.nodeIdAt(state.activeNodeIndex),
      activeNodeIndex: state.activeNodeIndex,
      online: false,
      role: 'unknown',
      term: 0,
      lastSeq: state.lastReceivedSeq,
      lastPingAt: 0,
      failovers: state.failovers.length,
    };
  }

  start(handlers: FailoverHandlers): void {
    this.handlers = handlers;
    handlers.onRuntime(this.status);
    void this.pingAndRecover();
    if (this.timer === null) {
      this.timer = window.setInterval(() => void this.pingAndRecover(), 1500);
    }
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus(): RuntimeStatus {
    return this.status;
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

  async pingAndRecover(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      let health: ClusterInfo | null = null;
      try {
        health = await this.gateway.health();
      } catch {
        this.update({ online: false });
        await this.recover('Ping al nodo activo falló');
      }

      if (health) {
        this.update({
          online: true,
          role: health.role,
          term: health.term,
          lastSeq: Math.max(this.status.lastSeq, health.lastSeq),
          lastPingAt: Date.now(),
          activeNodeId: this.gateway.getActiveNodeId(),
          activeNodeIndex: this.gateway.getActiveNodeIndex(),
        });

        if (health.role === 'passive') {
          const order = this.nodeOrder(this.gateway.getActiveNodeIndex());
          const active = await this.findActiveNode(order);
          if (active) {
            await this.switchTo(active.index, active.health, 'Se detectó un nodo activo');
          }
        }
      }

      try {
        if (this.status.online && Date.now() >= this.outboxNextAttemptAt) {
          const flushed = await this.syncOutbox.flush();
          if (flushed.sent > 0) this.handlers?.onOutboxFlushed?.(flushed.sent);
          this.registerOutboxResult(flushed);
        }
      } catch {
        this.scheduleOutboxRetry();
      }
    } finally {
      this.checking = false;
    }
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
      this.update({
        online: true,
        role: target.health.role,
        term: target.health.term,
        lastSeq: Math.max(this.status.lastSeq, target.health.lastSeq),
        lastPingAt: Date.now(),
      });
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
  ): Promise<void> {
    const from = fromId ?? this.gateway.getActiveNodeId();
    const to = this.gateway.nodeIdAt(index);

    this.gateway.setActiveNodeIndex(index);
    const state = this.local.load();
    const entry: FailoverLogEntry = { at: Date.now(), from, to, reason };
    const failovers = [...state.failovers, entry].slice(-50);
    this.local.save({ activeNodeIndex: index, failovers });

    this.handlers?.onLog(entry);
    this.update({
      activeNodeId: to,
      activeNodeIndex: index,
      online: true,
      role: health.role,
      term: health.term,
      lastSeq: Math.max(this.status.lastSeq, health.lastSeq),
      lastPingAt: Date.now(),
      failovers: failovers.length,
    });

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

  private update(patch: Partial<RuntimeStatus>): void {
    const previous = this.status;
    const next = { ...previous, ...patch };
    this.status = next;

    const changed =
      previous.activeNodeId !== next.activeNodeId ||
      previous.activeNodeIndex !== next.activeNodeIndex ||
      previous.online !== next.online ||
      previous.role !== next.role ||
      previous.term !== next.term ||
      previous.lastSeq !== next.lastSeq ||
      previous.failovers !== next.failovers;

    if (changed) this.handlers?.onRuntime(next);
  }
}
