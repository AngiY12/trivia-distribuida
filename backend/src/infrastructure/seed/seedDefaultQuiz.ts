import { Quiz } from '../../domain/quiz/Quiz';
import type { QuizRepository } from '../../application/ports/QuizRepository';
import type { Logger } from '../../application/ports/Logger';

export const SEED_QUIZ_ID = 'seed-sistemas-distribuidos';
const SEED_CREATED_AT = 1767225600000;

function buildSeedQuiz(): Quiz {
  return Quiz.create({
    id: SEED_QUIZ_ID,
    title: 'Trivia de Sistemas Distribuidos',
    createdAt: SEED_CREATED_AT,
    questions: [
      {
        id: 'seed-sd-q1',
        text: '¿Qué propiedad de un sistema distribuido le permite seguir funcionando aunque falle un nodo?',
        options: ['Consistencia fuerte', 'Tolerancia a fallos', 'Latencia cero', 'Acoplamiento fuerte'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q2',
        text: '¿Qué algoritmo de consenso se usa habitualmente para elegir un líder?',
        options: ['Bubble Sort', 'Raft', 'Dijkstra', 'HTTP'],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q3',
        text: '¿Qué significa el modo WAL de SQLite?',
        options: ['Write-Ahead Logging', 'Web Access Layer', 'Wide Area Link', 'Write-After Lock'],
        correctOptionIndex: 0,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q4',
        text: 'En una arquitectura activo-pasivo, ¿qué hace el nodo pasivo?',
        options: [
          'Solo atiende lecturas',
          'Replica el estado y asume el rol si el activo falla',
          'Genera todo el tráfico',
          'No participa en el clúster',
        ],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
      {
        id: 'seed-sd-q5',
        text: '¿Qué es el split-brain en un clúster?',
        options: [
          'Dividir la base de datos en tablas',
          'Dos nodos creyéndose líderes al mismo tiempo',
          'Un tipo de índice',
          'Una técnica de caché',
        ],
        correctOptionIndex: 1,
        timeLimitMs: 20000,
      },
    ],
  });
}

/**
 * Inserta un quiz de ejemplo idempotente al arrancar. Si la base está vacía lo crea;
 * si ya existen otros quizzes pero falta el de ejemplo, también lo agrega sin duplicarlo.
 */
export function seedDefaultQuiz(quizzes: QuizRepository, logger: Logger): void {
  if (quizzes.findById(SEED_QUIZ_ID)) {
    logger.info('Quiz de ejemplo ya presente', { quizId: SEED_QUIZ_ID });
    return;
  }

  const databaseWasEmpty = quizzes.list().length === 0;
  const quiz = buildSeedQuiz();
  quizzes.save(quiz);
  logger.info('Quiz de ejemplo insertado automáticamente', {
    quizId: SEED_QUIZ_ID,
    title: quiz.title,
    questions: quiz.questions.length,
    databaseWasEmpty,
  });
}
