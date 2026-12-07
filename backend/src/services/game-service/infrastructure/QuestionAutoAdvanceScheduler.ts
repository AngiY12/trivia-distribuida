import type { Logger } from '../../../shared/logging/Logger';
import type { GameService } from '../application/GameService';
import type { SyncClient } from '../application/SyncClient';

/**
 * Auto-avance de preguntas. Solo actúa en el nodo activo.
 * Consulta el rol por la cola y escribe eventos por el mismo camino que REST.
 */
export class QuestionAutoAdvanceScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly game: GameService,
    private readonly sync: SyncClient,
    private readonly logger: Logger,
    private readonly intervalMs = 1000,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const cluster = await this.sync.state();
      if (cluster.role !== 'active') return;
      const advanced = await this.game.advanceExpiredQuestions();
      if (advanced.length > 0) {
        this.logger.info('Avance automático por fin de tiempo', { sessions: advanced });
      }
    } catch (error) {
      this.logger.warn('Fallo en auto-avance de preguntas', { error: String(error) });
    } finally {
      this.running = false;
    }
  }
}
