import type { SessionState } from '../../domain/session/SessionState';
import type { Snapshot, SnapshotRepository } from '../../application/ports/SnapshotRepository';
import type { SqliteDatabase } from '../../infrastructure/db/SqliteDatabase';

interface SnapshotRow {
  id: number;
  session_id: string;
  seq: number;
  state: string;
  created_at: number;
}

export class SqliteSnapshotRepository implements SnapshotRepository {
  constructor(private readonly database: SqliteDatabase) {}

  save(sessionId: string, seq: number, state: SessionState): void {
    this.database.db
      .prepare(
        'INSERT INTO snapshots (session_id, seq, state, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(sessionId, seq, JSON.stringify(state), Date.now());
  }

  latest(sessionId: string): Snapshot | null {
    const row = this.database.db
      .prepare(
        'SELECT * FROM snapshots WHERE session_id = ? ORDER BY seq DESC LIMIT 1',
      )
      .get(sessionId) as unknown as SnapshotRow | undefined;
    if (!row) return null;
    return {
      sessionId: row.session_id,
      seq: Number(row.seq),
      state: JSON.parse(row.state) as SessionState,
      createdAt: Number(row.created_at),
    };
  }

  latestSeq(sessionId: string): number {
    const row = this.database.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS last FROM snapshots WHERE session_id = ?')
      .get(sessionId) as { last: number } | undefined;
    return Number(row?.last ?? 0);
  }
}
