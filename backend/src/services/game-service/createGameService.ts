import type { Server } from 'node:http';
import type { Clock } from '../../shared/clock/Clock';
import type { SqliteDatabase } from '../../shared/database/SqliteDatabase';
import type { MessageQueue } from '../../shared/message-queue/VirtualMessageQueue';
import type { Logger } from '../../shared/logging/Logger';
import type { DomainEventDto, SyncResetPayload } from '../../shared/messages';
import { QUEUE_TOPICS } from '../../shared/messages';
import { IdempotencyGuard } from './domain/IdempotencyGuard';
import { GameService } from './application/GameService';
import { SessionProjectionService } from './application/SessionProjectionService';
import { SqliteSessionRepository } from './adapters/SqliteSessionRepository';
import { QueueQuizClient } from './adapters/QueueQuizClient';
import { QueueSyncClient } from './adapters/QueueSyncClient';
import { RestSessionController } from './adapters/RestSessionController';
import { WebSocketSessionHandler } from './adapters/WebSocketSessionHandler';
import { QuestionAutoAdvanceScheduler } from './infrastructure/QuestionAutoAdvanceScheduler';

export interface GameServiceDependencies {
  database: SqliteDatabase;
  queue: MessageQueue;
  clock: Clock;
  logger: Logger;
}

export interface GameModule {
  gameService: GameService;
  controller: RestSessionController;
  scheduler: QuestionAutoAdvanceScheduler;
  initialize(): Promise<void>;
  createWebSocketHandler(server: Server): WebSocketSessionHandler;
}

export function createGameService(deps: GameServiceDependencies): GameModule {
  const repository = new SqliteSessionRepository(deps.database);
  const projection = new SessionProjectionService(repository);
  const gameService = new GameService(
    projection,
    new QueueQuizClient(deps.queue),
    new QueueSyncClient(deps.queue),
    deps.clock,
    new IdempotencyGuard(),
    deps.logger,
  );

  deps.queue.subscribe<DomainEventDto>(QUEUE_TOPICS.domainEvents, (event) => {
    gameService.handleDomainEvent(event);
  });

  deps.queue.subscribe<SyncResetPayload>(QUEUE_TOPICS.syncReset, (payload) => {
    gameService.handleSyncReset(payload);
  });

  return {
    gameService,
    controller: new RestSessionController(gameService),
    scheduler: new QuestionAutoAdvanceScheduler(
      gameService,
      new QueueSyncClient(deps.queue),
      deps.logger,
    ),
    initialize: () => gameService.initialize(),
    createWebSocketHandler: (server) =>
      new WebSocketSessionHandler(
        server,
        gameService,
        new QueueSyncClient(deps.queue),
        deps.queue,
        deps.logger,
      ),
  };
}
