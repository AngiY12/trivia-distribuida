import type { Clock } from '../../shared/clock/Clock';
import type { SqliteDatabase } from '../../shared/database/SqliteDatabase';
import type { MessageQueue } from '../../shared/message-queue/VirtualMessageQueue';
import type { Logger } from '../../shared/logging/Logger';
import type {
  DomainEventDto,
  QuizCreateRequest,
  QuizCreateResponse,
  QuizFetchRequest,
  QuizFetchResponse,
  QuizListResponse,
  SyncResetPayload,
} from '../../shared/messages';
import { QUEUE_TOPICS } from '../../shared/messages';
import { QuizService } from './application/QuizService';
import { SqliteQuizRepository } from './adapters/SqliteQuizRepository';
import { RestQuizController } from './adapters/RestQuizController';

export interface QuizServiceDependencies {
  database: SqliteDatabase;
  queue: MessageQueue;
  clock: Clock;
  logger: Logger;
}

export interface QuizModule {
  quizService: QuizService;
  controller: RestQuizController;
  initialize(): Promise<void>;
}

export function createQuizService(deps: QuizServiceDependencies): QuizModule {
  const repository = new SqliteQuizRepository(deps.database);
  const quizService = new QuizService(repository, deps.queue, deps.clock, deps.logger);

  deps.queue.handle<QuizFetchRequest, QuizFetchResponse>(
    QUEUE_TOPICS.quizFetch,
    (request) => ({
      quiz: repository.findById(request.quizId)?.toJSON() ?? null,
    }),
  );

  deps.queue.handle<Record<string, never>, QuizListResponse>(
    QUEUE_TOPICS.quizList,
    () => ({ quizzes: quizService.list() }),
  );

  deps.queue.handle<QuizCreateRequest, QuizCreateResponse>(
    QUEUE_TOPICS.quizCreate,
    async (request) => ({ quiz: await quizService.create(request) }),
  );

  deps.queue.subscribe<DomainEventDto>(QUEUE_TOPICS.domainEvents, (event) => {
    quizService.applyEvent(event);
  });

  deps.queue.subscribe<SyncResetPayload>(QUEUE_TOPICS.syncReset, (payload) => {
    quizService.rebuild(payload.events);
  });

  return {
    quizService,
    controller: new RestQuizController(quizService),
    initialize: () => quizService.initialize(),
  };
}
