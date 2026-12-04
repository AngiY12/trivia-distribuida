import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Base de datos local por nodo. SQLite SIEMPRE en modo WAL.
 * El modo WAL permite lecturas concurrentes durante escrituras y mejora
 * la durabilidad/replicación del log de eventos.
 */
export class SqliteDatabase {
  readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  get journalMode(): string {
    const row = this.db.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode: string }
      | undefined;
    return row?.journal_mode ?? 'unknown';
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq        INTEGER PRIMARY KEY,
        event_id   TEXT NOT NULL UNIQUE,
        type       TEXT NOT NULL,
        session_id TEXT,
        payload    TEXT NOT NULL,
        timestamp  INTEGER NOT NULL,
        origin     TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS quizzes (
        id         TEXT PRIMARY KEY,
        data       TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS snapshots (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        seq        INTEGER NOT NULL,
        state      TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_session
        ON snapshots (session_id, seq DESC);

      CREATE INDEX IF NOT EXISTS idx_events_session
        ON events (session_id, seq);
    `);
  }

  close(): void {
    this.db.close();
  }
}
