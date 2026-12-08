import type { DomainEventDto } from '../../../shared/messages';
import type { SessionRepository } from './SessionRepository';
import type { SessionState } from '../domain/SessionState';
import { StateReconciler } from '../domain/StateReconciler';

/**
 * Read model de sesiones de game-service.
 * Se reconstruye únicamente desde eventos del contrato y persiste snapshots
 * en la DB de juego, sin acceder a la DB de quizzes ni al log de sync.
 */
export class SessionProjectionService {
  private readonly cache = new Map<string, SessionState>();

  constructor(private readonly repository: SessionRepository) {}

  rebuild(events: DomainEventDto[]): void {
    this.cache.clear();
    this.repository.clear();
    for (const event of events) {
      this.apply(event);
    }
  }

  apply(event: DomainEventDto): SessionState | null {
    if (!event.sessionId) return null;

    let state =
      event.type === 'SESSION_CREATED'
        ? StateReconciler.apply(null, event)
        : this.cache.get(event.sessionId) ?? this.repository.load(event.sessionId);

    if (event.type !== 'SESSION_CREATED' && state) {
      state = StateReconciler.apply(state, event);
    }

    if (state) {
      this.cache.set(event.sessionId, state);
      this.repository.save(state, event.seq);
    }
    return state;
  }

  get(sessionId: string): SessionState | null {
    const cached = this.cache.get(sessionId);
    if (cached) return cached;
    const loaded = this.repository.load(sessionId);
    if (loaded) this.cache.set(sessionId, loaded);
    return loaded;
  }

  findByPin(pin: string): SessionState | null {
    for (const state of this.cache.values()) {
      if (state.pin === pin) return state;
    }
    for (const state of this.repository.list()) {
      this.cache.set(state.id, state);
      if (state.pin === pin) return state;
    }
    return null;
  }

  list(): SessionState[] {
    const sessions = this.repository.list();
    for (const state of sessions) this.cache.set(state.id, state);
    return sessions;
  }

  clear(): void {
    this.cache.clear();
    this.repository.clear();
  }
}
