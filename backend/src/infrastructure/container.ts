import { createServer, type Server } from 'node:http';
import express, { type Express } from 'express';
import cors from 'cors';
import { Quiz } from '../domain/quiz/Quiz';
import type {
  QuizCreatedPayload,
  SessionCreatedPayload,
} from '../domain/events/DomainEvent';
import { IdempotencyGuard } from '../domain/services/IdempotencyGuard';
import { EventBus } from '../application/services/EventBus';
import { SessionProjectionService } from '../application/services/SessionProjectionService';
import { ConsensusReplicationUseCase } from '../application/usecases/ConsensusReplicationUseCase';
import { ManageQuizUseCase } from '../application/usecases/ManageQuizUseCase';
import { LiveSessionUseCase } from '../application/usecases/LiveSessionUseCase';
import { SubmitAnswerUseCase } from '../application/usecases/SubmitAnswerUseCase';
import { ResumeSessionUseCase } from '../application/usecases/ResumeSessionUseCase';
import type { Logger } from '../application/ports/Logger';
import type { EventStore } from '../application/ports/EventStore';
import { SqliteDatabase } from './db/SqliteDatabase';
import { SqliteEventStore } from '../adapters/outbound/SqliteEventStore';
import { SqliteQuizRepository } from '../adapters/outbound/SqliteQuizRepository';
import { SqliteSnapshotRepository } from '../adapters/outbound/SqliteSnapshotRepository';
import { HttpPeerTransport } from '../adapters/outbound/HttpPeerTransport';
import { RestQuizController } from '../adapters/inbound/RestQuizController';
import { RestSessionController } from '../adapters/inbound/RestSessionController';
import { RestClusterController } from '../adapters/inbound/RestClusterController';
import { P2PReplicationReceiver } from '../adapters/inbound/P2PReplicationReceiver';
import { WebSocketSessionHandler } from '../adapters/inbound/WebSocketSessionHandler';
import { createErrorHandler } from '../adapters/inbound/http';
import { LeaderElection } from './cluster/LeaderElection';
import { HeartbeatScheduler } from './p2p/HeartbeatScheduler';
import { QuestionAutoAdvanceScheduler } from './scheduler/QuestionAutoAdvanceScheduler';
import { ConsoleLogger } from './logging/ConsoleLogger';
import { SystemClock } from './clock/SystemClock';
import { loadConfig, type NodeConfig } from './config/config';
import { seedDefaultQuiz } from './seed/seedDefaultQuiz';

function rebuildReadModels(
  store: EventStore,
  quizzes: SqliteQuizRepository,
  projection: SessionProjectionService,
  logger: Logger,
): void {
  for (const event of store.all()) {
    if (event.type === 'QUIZ_CREATED') {
      const payload = event.payload as unknown as QuizCreatedPayload;
      quizzes.save(Quiz.fromJSON(payload.quiz));
    } else if (event.type === 'SESSION_CREATED') {
      const payload = event.payload as unknown as SessionCreatedPayload;
      quizzes.save(Quiz.fromJSON(payload.quiz));
    }
  }
  projection.rebuild();
  logger.info('Read models reconstruidos desde el log', {
    events: store.count(),
    sessions: projection.list().length,
  });
}

export interface ApplicationContext {
  config: NodeConfig;
  logger: Logger;
  database: SqliteDatabase;
  eventStore: SqliteEventStore;
  quizRepository: SqliteQuizRepository;
  snapshotRepository: SqliteSnapshotRepository;
  projection: SessionProjectionService;
  election: LeaderElection;
  peer: HttpPeerTransport;
  consensus: ConsensusReplicationUseCase;
  manageQuiz: ManageQuizUseCase;
  liveSession: LiveSessionUseCase;
  submitAnswer: SubmitAnswerUseCase;
  resumeSession: ResumeSessionUseCase;
  scheduler: HeartbeatScheduler;
  autoAdvance: QuestionAutoAdvanceScheduler;
  app: Express;
  server: Server;
  wsHandler: WebSocketSessionHandler;
  start(): void;
  stop(): Promise<void>;
}

export function buildApplication(config: NodeConfig = loadConfig()): ApplicationContext {
  const logger = new ConsoleLogger(config.nodeId);
  const clock = new SystemClock();
  const database = new SqliteDatabase(config.dbPath);
  const eventStore = new SqliteEventStore(database);
  const quizRepository = new SqliteQuizRepository(database);
  const snapshotRepository = new SqliteSnapshotRepository(database);
  const projection = new SessionProjectionService(eventStore, snapshotRepository);
  const bus = new EventBus();
  const election = new LeaderElection(
    config.nodeId,
    config.initialRole,
    () => clock.now(),
    config.heartbeatTimeoutMs,
  );
  const peer = new HttpPeerTransport(config.peerUrl);
  const consensus = new ConsensusReplicationUseCase(
    config.nodeId,
    eventStore,
    peer,
    bus,
    election,
    projection,
    quizRepository,
    clock,
    logger,
  );
  const idempotency = new IdempotencyGuard();

  rebuildReadModels(eventStore, quizRepository, projection, logger);
  seedDefaultQuiz(quizRepository, logger);
  idempotency.seed(eventStore.all().map((event) => event.eventId));

  const manageQuiz = new ManageQuizUseCase(quizRepository, consensus, clock);
  const liveSession = new LiveSessionUseCase(quizRepository, consensus, projection, clock);
  const submitAnswer = new SubmitAnswerUseCase(
    consensus,
    projection,
    eventStore,
    clock,
    idempotency,
  );
  const resumeSession = new ResumeSessionUseCase(eventStore, projection, election);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  const quizController = new RestQuizController(manageQuiz);
  const sessionController = new RestSessionController(
    liveSession,
    submitAnswer,
    resumeSession,
    projection,
  );
  const clusterController = new RestClusterController(config, election, eventStore, database);
  const p2pReceiver = new P2PReplicationReceiver(election, consensus, eventStore, logger);

  app.use('/api/quizzes', quizController.router());
  app.use('/api/sessions', sessionController.router());
  app.use('/api', clusterController.router());
  app.use('/', clusterController.router());
  app.use('/p2p', p2pReceiver.router());
  app.use(createErrorHandler(logger));

  const server = createServer(app);
  const wsHandler = new WebSocketSessionHandler(
    server,
    eventStore,
    projection,
    bus,
    election,
    logger,
  );
  wsHandler.start();

  const scheduler = new HeartbeatScheduler(
    election,
    peer,
    consensus,
    eventStore,
    logger,
    config.heartbeatIntervalMs,
  );
  const autoAdvance = new QuestionAutoAdvanceScheduler(liveSession, election, logger);

  const start = (): void => {
    server.listen(config.port, config.host, () => {
      logger.info('Nodo de trivia escuchando', {
        host: config.host,
        port: config.port,
        role: election.role(),
        term: election.term(),
        peerUrl: config.peerUrl,
        dbPath: config.dbPath,
        journalMode: database.journalMode,
      });
      scheduler.start();
      autoAdvance.start();
      if (!election.isLeader()) {
        setTimeout(() => void consensus.syncWithPeer(), 600);
      }
    });
  };

  const stop = async (): Promise<void> => {
    autoAdvance.stop();
    scheduler.stop();
    wsHandler.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    database.close();
    logger.info('Nodo detenido');
  };

  return {
    config,
    logger,
    database,
    eventStore,
    quizRepository,
    snapshotRepository,
    projection,
    election,
    peer,
    consensus,
    manageQuiz,
    liveSession,
    submitAnswer,
    resumeSession,
    scheduler,
    autoAdvance,
    app,
    server,
    wsHandler,
    start,
    stop,
  };
}
