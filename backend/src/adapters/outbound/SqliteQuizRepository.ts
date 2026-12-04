import { Quiz, type QuizProps } from '../../domain/quiz/Quiz';
import type { QuizRepository } from '../../application/ports/QuizRepository';
import type { SqliteDatabase } from '../../infrastructure/db/SqliteDatabase';

interface QuizRow {
  id: string;
  data: string;
  created_at: number;
}

export class SqliteQuizRepository implements QuizRepository {
  constructor(private readonly database: SqliteDatabase) {}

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
}
