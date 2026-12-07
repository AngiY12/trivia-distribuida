import type { SqliteDatabase } from '../../../shared/database/SqliteDatabase';
import type { SessionRepository } from '../application/SessionRepository';
import type { SessionState } from '../domain/SessionState';

interface SessionRow {
  id: string;
  data: string;
  last_seq: number;
}

/**
 * Persistencia SQLite WAL exclusiva de game-service.
 * La base se configura con un archivo propio por nodo (game.db).
 */
export class SqliteSessionRepository implements SessionRepository {
  constructor(private readonly database: SqliteDatabase) {
    this.database.db.exec(`
      CREATE TABLE IF NOT EXISTS game_sessions (
        id       TEXT PRIMARY KEY,
        data     TEXT NOT NULL,
        last_seq INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS game_meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  save(state: SessionState, seq: number): void {
    this.database.db
      .prepare(
        `INSERT INTO game_sessions (id, data, last_seq) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, last_seq = excluded.last_seq`,
      )
      .run(state.id, JSON.stringify(state), seq);
    this.database.db
      .prepare(
        `INSERT INTO game_meta (key, value) VALUES ('lastSeq', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(String(seq));
  }

  load(sessionId: string): SessionState | null {
    const row = this.database.db
      .prepare('SELECT * FROM game_sessions WHERE id = ? LIMIT 1')
      .get(sessionId) as unknown as SessionRow | undefined;
    if (!row) return null;
    return JSON.parse(row.data) as SessionState;
  }

  list(): SessionState[] {
    const rows = this.database.db
      .prepare('SELECT * FROM game_sessions ORDER BY last_seq ASC')
      .all() as unknown as SessionRow[];
    return rows.map((row) => JSON.parse(row.data) as SessionState);
  }

  clear(): void {
    this.database.db.exec('DELETE FROM game_sessions; DELETE FROM game_meta;');
  }

  lastSeq(): number {
    const row = this.database.db
      .prepare("SELECT value FROM game_meta WHERE key = 'lastSeq' LIMIT 1")
      .get() as { value: string } | undefined;
    return Number(row?.value ?? 0);
  }
}
