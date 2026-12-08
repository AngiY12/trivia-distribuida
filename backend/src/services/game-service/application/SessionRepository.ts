import type { SessionState } from '../domain/SessionState';

/**
 * Puerto de persistencia exclusivo de game-service.
 * Solo este servicio conoce la tabla de proyecciones de juego.
 */
export interface SessionRepository {
  save(state: SessionState, seq: number): void;
  load(sessionId: string): SessionState | null;
  list(): SessionState[];
  clear(): void;
  lastSeq(): number;
}
