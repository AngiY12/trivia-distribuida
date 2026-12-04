import type { Quiz } from '../../domain/quiz/Quiz';

export interface QuizRepository {
  save(quiz: Quiz): void;
  findById(id: string): Quiz | null;
  list(): Quiz[];
}
