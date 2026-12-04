import type { SessionState } from '../../domain/session/SessionState';

export interface Snapshot {
  sessionId: string;
  seq: number;
  state: SessionState;
  createdAt: number;
}

export interface SnapshotRepository {
  save(sessionId: string, seq: number, state: SessionState): void;
  latest(sessionId: string): Snapshot | null;
  latestSeq(sessionId: string): number;
}
