import type { Logger } from '../../application/ports/Logger';
import type { LiveSessionUseCase } from '../../application/usecases/LiveSessionUseCase';
import type { LeaderElection } from '../cluster/LeaderElection';

/**
 * Cierra el ciclo de cada pregunta sin intervención del Host.
 * Solo el nodo activo avanza; tras un failover el nuevo líder retoma
 * las sesiones cuyo `questionEndsAt` ya venció.
 */
export class QuestionAutoAdvanceScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly liveSession: LiveSessionUseCase,
    private readonly election: LeaderElection,
    private readonly logger: Logger,
    private readonly intervalMs = 250,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    if (this.running || !this.election.isLeader()) return;
    this.running = true;
    try {
      const advanced = this.liveSession.advanceExpiredQuestions();
      if (advanced.length > 0) {
        this.logger.info('Avance automático por fin de tiempo', {
          sessions: advanced,
        });
      }
    } catch (error) {
      this.logger.warn('No se pudo ejecutar el avance automático', {
        error: String(error),
      });
    } finally {
      this.running = false;
    }
  }
}
