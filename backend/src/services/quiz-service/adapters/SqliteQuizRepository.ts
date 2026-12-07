import type { SqliteDatabase } from '../../../shared/database/SqliteDatabase';
import type { QuizProps } from '../domain/Quiz';
import { Quiz } from '../domain/Quiz';
import type { QuizRepository } from '../application/QuizRepository';

interface QuizRow {
  id: string;
  data: string;
  created_at: number;
}

/**
 * Persistencia exclusiva del banco de quizzes.
 * Solo quiz-service consulta la tabla `quizzes`.
 */
export class SqliteQuizRepository implements QuizRepository {
  constructor(private readonly database: SqliteDatabase) {
    this.database.db.exec(`
      CREATE TABLE IF NOT EXISTS quizzes (
        id         TEXT PRIMARY KEY,
        data       TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
  }

  save(quiz: Quiz): void {
    const json = quiz.toJSON();
    this.database.db
      .prepare(
        `INSERT INTO quizzes (id, data, created_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run(json.id, JSON.stringify(json), json.createdAt);
  }

  findById(id: string): Quiz | null {
    const row = this.database.db
      .prepare('SELECT * FROM quizzes WHERE id = ? LIMIT 1')
      .get(id) as unknown as QuizRow | undefined;
    if (!row) return null;
    return Quiz.fromJSON(JSON.parse(row.data) as QuizProps);
  }

  list(): Quiz[] {
    const rows = this.database.db
      .prepare('SELECT * FROM quizzes ORDER BY created_at ASC')
      .all() as unknown as QuizRow[];
    return rows.map((row) => Quiz.fromJSON(JSON.parse(row.data) as QuizProps));
  }

  clear(): void {
    this.database.db.exec('DELETE FROM quizzes');
  }
}
