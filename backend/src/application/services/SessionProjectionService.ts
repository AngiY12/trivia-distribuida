import { StateReconciler } from '../../domain/services/StateReconciler';
import type { DomainEvent } from '../../domain/events/DomainEvent';
import type { SessionState } from '../../domain/session/SessionState';
import type { EventStore } from '../ports/EventStore';
import type { SnapshotRepository } from '../ports/SnapshotRepository';

const SNAPSHOT_EVERY = 25;

/**
 * Read model de sesiones en vivo. Se hidrata con snapshot + eventos
 * posteriores y se actualiza de forma incremental con cada evento aplicado.
 */
export class SessionProjectionService {
  private readonly cache = new Map<string, SessionState>();

  constructor(
    private readonly store: EventStore,
    private readonly snapshots: SnapshotRepository,
  ) {}

  rebuild(): void {
    this.cache.clear();
    for (const sessionId of this.store.listSessionIds()) {
      this.load(sessionId);
    }
  }

  load(sessionId: string): SessionState | null {
    const snapshot = this.snapshots.latest(sessionId);
    let state = snapshot ? (snapshot.state as SessionState) : null;
    const since = snapshot ? snapshot.seq : 0;
    const events = this.store.getSince(since).filter((e) => e.sessionId === sessionId);
    for (const event of events) {
      state = StateReconciler.apply(state, event);
    }
    if (state) this.cache.set(sessionId, state);
    return state;
  }

  get(sessionId: string): SessionState | null {
    const cached = this.cache.get(sessionId);
    if (cached) return cached;
    return this.load(sessionId);
  }

  apply(event: DomainEvent): SessionState | null {
    if (!event.sessionId) return null;

    let state = this.cache.get(event.sessionId) ?? null;
    if (event.type === 'SESSION_CREATED') {
      state = StateReconciler.apply(null, event);
    } else if (state) {
      state = StateReconciler.apply(state, event);
    } else {
      state = this.load(event.sessionId);
    }

    if (state) {
      this.cache.set(event.sessionId, state);
      if (event.type === 'SESSION_ENDED' || event.seq % SNAPSHOT_EVERY === 0) {
        this.snapshots.save(event.sessionId, event.seq, state);
      }
    }
    return state;
  }

  findByPin(pin: string): SessionState | null {
    for (const state of this.cache.values()) {
      if (state.pin === pin) return state;
    }
    return null;
  }

  list(): SessionState[] {
    return [...this.cache.values()];
  }

  clear(): void {
    this.cache.clear();
  }
}
