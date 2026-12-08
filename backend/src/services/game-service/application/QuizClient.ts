import type { QuizDto } from '../../../shared/messages';

/**
 * Puerto de lectura de quizzes. game-service no importa quiz-service:
 * solo habla con la cola virtual.
 */
export interface QuizClient {
  fetch(quizId: string): Promise<QuizDto | null>;
}
