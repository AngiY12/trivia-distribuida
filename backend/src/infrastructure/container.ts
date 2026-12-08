import { createServer, type Server } from 'node:http';
import express, { type Express } from 'express';
import cors from 'cors';
import type { Logger } from '../shared/logging/Logger';
import { ConsoleLogger } from '../shared/logging/ConsoleLogger';
import { SystemClock } from '../shared/clock/SystemClock';
import { SqliteDatabase } from '../shared/database/SqliteDatabase';
import { VirtualMessageQueue } from '../shared/message-queue/VirtualMessageQueue';
import { createErrorHandler } from '../shared/http';
import { loadConfig, type NodeConfig } from './config/config';
import {
  createSyncService,
  type SyncModule,
} from '../services/sync-service/createSyncService';
import type { SyncConfig } from '../services/sync-service/SyncConfig';
import {
  createQuizService,
  type QuizModule,
} from '../services/quiz-service/createQuizService';
import {
  createGameService,
  type GameModule,
} from '../services/game-service/createGameService';
import type { WebSocketSessionHandler } from '../services/game-service/adapters/WebSocketSessionHandler';

export interface ApplicationContext {
  config: NodeConfig;
  logger: Logger;
  queue: VirtualMessageQueue;
  databases: {
    sync: SqliteDatabase;
    quiz: SqliteDatabase;
    game: SqliteDatabase;
  };
  syncModule: SyncModule;
  quizModule: QuizModule;
  gameModule: GameModule;
  app: Express;
  server: Server;
  wsHandler: WebSocketSessionHandler;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Wiring de un nodo completo.
 *
 * Cada nodo contiene su propio frontend (contenedor aparte), su backend y
 * tres bases SQLite WAL independientes: sync-log, quiz y game.
 * Los servicios lógicos solo se comunican por la cola virtual en memoria.
 */
export function buildApplication(config: NodeConfig = loadConfig()): ApplicationContext {
  const logger = new ConsoleLogger(config.nodeId);
  const clock = new SystemClock();
  const queue = new VirtualMessageQueue((error, topic) => {
    logger.error('Error no controlado en la cola virtual', {
      topic,
      error: String(error),
    });
  });

  const syncDatabase = new SqliteDatabase(config.syncDbPath);
  const quizDatabase = new SqliteDatabase(config.quizDbPath);
  const gameDatabase = new SqliteDatabase(config.gameDbPath);

  const syncConfig: SyncConfig = {
    nodeId: config.nodeId,
    peerId: config.peerId,
    peerUrl: config.peerUrl,
    initialRole: config.initialRole,
    heartbeatIntervalMs: config.heartbeatIntervalMs,
    heartbeatTimeoutMs: config.heartbeatTimeoutMs,
    peerTimeoutMs: config.peerTimeoutMs,
  };

  const syncModule = createSyncService({
    config: syncConfig,
    database: syncDatabase,
    clock,
    logger,
    queue,
  });

  const quizModule = createQuizService({
    database: quizDatabase,
    queue,
    clock,
    logger,
  });

  const gameModule = createGameService({
    database: gameDatabase,
    queue,
    clock,
    logger,
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.use('/api/quizzes', quizModule.controller.router());
  app.use('/api/sessions', gameModule.controller.router());
  app.use('/api', syncModule.clusterController.router());
  app.use('/', syncModule.clusterController.router());
  app.use('/p2p', syncModule.p2pReceiver.router());
  app.use(createErrorHandler(logger));

  const server = createServer(app);
  const wsHandler = gameModule.createWebSocketHandler(server);
  wsHandler.start();

  let started = false;

  const start = async (): Promise<void> => {
    if (started) return;
    started = true;

    await quizModule.initialize();
    await gameModule.initialize();

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(config.port, config.host);
    });

    logger.info('Nodo de trivia escuchando', {
      host: config.host,
      port: config.port,
      role: syncModule.election.role(),
      term: syncModule.election.term(),
      peerUrl: config.peerUrl,
      databases: {
        quiz: config.quizDbPath,
        game: config.gameDbPath,
        sync: config.syncDbPath,
      },
      journalMode: syncDatabase.journalMode,
    });

    syncModule.scheduler.start();
    gameModule.scheduler.start();

    if (!syncModule.election.isLeader()) {
      setTimeout(() => void syncModule.syncService.syncWithPeer(), 600);
    }
  };

  const stop = async (): Promise<void> => {
    gameModule.scheduler.stop();
    syncModule.scheduler.stop();
    wsHandler.close();
    queue.close();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });

    syncDatabase.close();
    quizDatabase.close();
    gameDatabase.close();
    logger.info('Nodo detenido');
  };

  return {
    config,
    logger,
    queue,
    databases: {
      sync: syncDatabase,
      quiz: quizDatabase,
      game: gameDatabase,
    },
    syncModule,
    quizModule,
    gameModule,
    app,
    server,
    wsHandler,
    start,
    stop,
  };
}
