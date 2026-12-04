import type {
  ClientLocalState,
  FailoverLogEntry,
} from '../../domain/models';
import type { LocalStateStore } from '../../application/ports';

const STORAGE_KEY = 'trivia.smartclient.v1';

const DEFAULT_STATE: ClientLocalState = {
  activeNodeIndex: 0,
  lastReceivedSeq: 0,
  player: null,
  host: null,
  failovers: [],
};

/**
 * Persistencia del Smart Client en localStorage.
 * Sobrevive a recargas y a la caída de un nodo.
 */
export class BrowserLocalStateStore implements LocalStateStore {
  load(): ClientLocalState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw) as Partial<ClientLocalState>;
      return {
        activeNodeIndex: parsed.activeNodeIndex ?? 0,
        lastReceivedSeq: parsed.lastReceivedSeq ?? 0,
        player: parsed.player ?? null,
        host: parsed.host ?? null,
        failovers: parsed.failovers ?? [],
      };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  save(patch: Partial<ClientLocalState>): void {
    const current = this.load();
    const next: ClientLocalState = { ...current, ...patch };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Sin almacenamiento disponible: se opera en memoria.
    }
  }

  appendFailover(entry: FailoverLogEntry): void {
    const current = this.load();
    this.save({ failovers: [...current.failovers, entry].slice(-50) });
  }

  reset(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // noop
    }
  }
}
