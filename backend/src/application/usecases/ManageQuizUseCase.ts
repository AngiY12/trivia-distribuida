import { randomUUID } from 'node:crypto';
import { Quiz, type QuizProps } from '../../domain/quiz/Quiz';
import type { QuestionProps } from '../../domain/quiz/Question';
import type { QuizRepository } from '../ports/QuizRepository';
import type { Clock } from '../ports/Clock';
import type { ConsensusReplicationUseCase } from './ConsensusReplicationUseCase';
import { resolveQuestionTimeLimitMs } from '../services/QuestionTiming';
import { NotFoundError, ValidationError } from '../errors';

export interface CreateQuizInput {
  title: string;
  questions: Array<{
    text: string;
    options: string[];
    correctOptionIndex: number;
    timeLimitMs?: number;
    timeLimitSeconds?: number;
  }>;
}

export class ManageQuizUseCase {
  constructor(
    private readonly quizzes: QuizRepository,
    private readonly consensus: ConsensusReplicationUseCase,
    private readonly clock: Clock,
  ) {}

  create(input: CreateQuizInput): QuizProps {
    if (!input || !Array.isArray(input.questions) || input.questions.length === 0) {
      throw new ValidationError('El quiz requiere al menos una pregunta');
    }

    const now = this.clock.now();
    const questions: QuestionProps[] = input.questions.map((q) => ({
      id: randomUUID(),
      text: q.text,
      options: q.options,
      correctOptionIndex: q.correctOptionIndex,
      timeLimitMs: resolveQuestionTimeLimitMs(q),
    }));

    const quiz = Quiz.create({
      id: randomUUID(),
      title: input.title,
      questions,
      createdAt: now,
    });

    this.consensus.append('QUIZ_CREATED', { quiz: quiz.toJSON() }, null);
    return quiz.toJSON();
  }

  list(): QuizProps[] {
    return this.quizzes.list().map((quiz) => quiz.toJSON());
  }

  get(id: string): QuizProps {
    const quiz = this.quizzes.findById(id);
    if (!quiz) throw new NotFoundError('Quiz no encontrado');
    return quiz.toJSON();
  }
}
