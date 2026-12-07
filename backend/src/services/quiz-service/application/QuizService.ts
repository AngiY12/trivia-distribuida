import { randomUUID } from 'node:crypto';
import type {
  DomainEventDto,
  QuizCreateRequest,
  QuizDto,
  SyncAppendRequest,
  SyncAppendResponse,
  SyncEventsAllResponse,
} from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { Clock } from '../../../shared/clock/Clock';
import type { Logger } from '../../../shared/logging/Logger';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import { NotFoundError, ValidationError } from '../../../shared/errors';
import { Quiz, type QuizProps } from '../domain/Quiz';
import type { QuestionProps } from '../domain/Question';
import type { QuizRepository } from './QuizRepository';
import { resolveQuestionTimeLimitMs } from './QuestionTiming';
import { seedDefaultQuiz } from '../seed/seedDefaultQuiz';

/**
 * Servicio autónomo del banco de quizzes. No importa nada de game-service
 * ni de sync-service: para escribir/publicar usa únicamente la cola.
 */
export class QuizService {
  constructor(
    private readonly quizzes: QuizRepository,
    private readonly queue: MessageQueue,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {
    seedDefaultQuiz(this.quizzes, this.logger);
  }

  async create(input: QuizCreateRequest): Promise<QuizDto> {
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

    const request: SyncAppendRequest = {
      type: 'QUIZ_CREATED',
      payload: { quiz: quiz.toJSON() },
      sessionId: null,
    };
    const { event } = await this.queue.request<SyncAppendRequest, SyncAppendResponse>(
      QUEUE_TOPICS.syncAppend,
      request,
    );
    this.applyEvent(event);
    return quiz.toJSON();
  }

  list(): QuizDto[] {
    return this.quizzes.list().map((quiz) => quiz.toJSON());
  }

  get(id: string): QuizDto {
    const quiz = this.quizzes.findById(id);
    if (!quiz) throw new NotFoundError('Quiz no encontrado');
    return quiz.toJSON();
  }

  applyEvent(event: DomainEventDto): void {
    if (event.type !== 'QUIZ_CREATED' && event.type !== 'SESSION_CREATED') return;
    const payload = event.payload as unknown as { quiz?: QuizDto };
    if (!payload.quiz) return;
    this.quizzes.save(Quiz.fromJSON(payload.quiz as QuizProps));
  }

  rebuild(events: DomainEventDto[]): void {
    this.quizzes.clear();
    for (const event of events) this.applyEvent(event);
    seedDefaultQuiz(this.quizzes, this.logger);
  }

  async initialize(): Promise<void> {
    const { events } = await this.queue.request<Record<string, never>, SyncEventsAllResponse>(
      QUEUE_TOPICS.syncEventsAll,
      {},
    );
    this.rebuild(events);
    this.logger.info('Read model de quizzes reconstruido', {
      events: events.length,
      quizzes: this.quizzes.list().length,
    });
  }
}
