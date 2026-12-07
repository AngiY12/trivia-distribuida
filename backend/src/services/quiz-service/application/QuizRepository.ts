import type { Quiz } from '../domain/Quiz';

export interface QuizRepository {
  save(quiz: Quiz): void;
  findById(id: string): Quiz | null;
  list(): Quiz[];
  clear(): void;
}
