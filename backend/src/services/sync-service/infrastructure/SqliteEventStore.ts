import type { DomainEventDto, EventTypeDto } from '../../../shared/messages';
import type { SqliteDatabase } from '../../../shared/database/SqliteDatabase';
import type { SyncEventStore } from '../domain/SyncEventStore';

interface EventRow {
  seq: number;
  event_id: string;
  type: string;
  session_id: string | null;
  payload: string;
  timestamp: number;
  origin: string;
}

function toEvent(row: EventRow): DomainEventDto {
  return {
    seq: Number(row.seq),
    eventId: row.event_id,
    type: row.type as EventTypeDto,
    sessionId: row.session_id,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    timestamp: Number(row.timestamp),
    origin: row.origin,
  };
}

/**
 * Persistencia exclusiva del log de eventos de sync-service.
 * Solo este servicio consulta la tabla `events`.
 */
export class SqliteEventStore implements SyncEventStore {
  constructor(private readonly database: SqliteDatabase) {
    this.database.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq        INTEGER PRIMARY KEY,
        event_id   TEXT NOT NULL UNIQUE,
        type       TEXT NOT NULL,
        session_id TEXT,
        payload    TEXT NOT NULL,
        timestamp  INTEGER NOT NULL,
        origin     TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_session
        ON events (session_id, seq);
    `);
  }

  append(event: DomainEventDto): void {
    this.database.db
      .prepare(
        `INSERT OR IGNORE INTO events (seq, event_id, type, session_id, payload, timestamp, origin)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.seq,
        event.eventId,
        event.type,
        event.sessionId,
        JSON.stringify(event.payload),
        event.timestamp,
        event.origin,
      );
  }

  appendMany(events: DomainEventDto[]): void {
    this.database.db.exec('BEGIN');
    try {
      for (const event of events) this.append(event);
      this.database.db.exec('COMMIT');
    } catch (error) {
      this.database.db.exec('ROLLBACK');
      throw error;
    }
  }

  replaceAll(events: DomainEventDto[]): void {
    this.database.db.exec('BEGIN');
    try {
      this.database.db.exec('DELETE FROM events');
      for (const event of events) this.append(event);
      this.database.db.exec('COMMIT');
    } catch (error) {
      this.database.db.exec('ROLLBACK');
      throw error;
    }
  }

  lastSeq(): number {
    const row = this.database.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS last FROM events')
      .get() as { last: number } | undefined;
    return Number(row?.last ?? 0);
  }

  getSince(seq: number): DomainEventDto[] {
    const rows = this.database.db
      .prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq ASC')
      .all(seq) as unknown as EventRow[];
    return rows.map(toEvent);
  }

  all(): DomainEventDto[] {
    const rows = this.database.db
      .prepare('SELECT * FROM events ORDER BY seq ASC')
      .all() as unknown as EventRow[];
    return rows.map(toEvent);
  }

  hasEvent(eventId: string): boolean {
    const row = this.database.db
      .prepare('SELECT 1 AS found FROM events WHERE event_id = ? LIMIT 1')
      .get(eventId) as { found: number } | undefined;
    return Boolean(row);
  }

  getByEventId(eventId: string): DomainEventDto | null {
    const row = this.database.db
      .prepare('SELECT * FROM events WHERE event_id = ? LIMIT 1')
      .get(eventId) as unknown as EventRow | undefined;
    return row ? toEvent(row) : null;
  }

  truncateAfter(seq: number): void {
    this.database.db.prepare('DELETE FROM events WHERE seq > ?').run(seq);
  }

  listSessionIds(): string[] {
    const rows = this.database.db
      .prepare(
        'SELECT DISTINCT session_id FROM events WHERE session_id IS NOT NULL ORDER BY session_id',
      )
      .all() as unknown as Array<{ session_id: string }>;
    return rows.map((row) => row.session_id);
  }

  count(): number {
    const row = this.database.db
      .prepare('SELECT COUNT(*) AS total FROM events')
      .get() as { total: number } | undefined;
    return Number(row?.total ?? 0);
  }
}
