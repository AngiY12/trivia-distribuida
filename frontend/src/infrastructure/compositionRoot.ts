import { HttpQuizGateway } from '../adapters/gateways/HttpQuizGateway';
import { WsRealtimeClient } from '../adapters/realtime/WsRealtimeClient';
import { IndexedDbOutboxRepo } from '../adapters/repositories/IndexedDbOutboxRepo';
import { BrowserLocalStateStore } from '../adapters/storage/LocalStateStore';
import { TriviaAppController } from '../adapters/ui/TriviaAppController';
import { ManageQuizClientUC } from '../application/usecases/ManageQuizClientUC';
import { JoinAndAnswerUC } from '../application/usecases/JoinAndAnswerUC';
import { SyncOutboxUC } from '../application/usecases/SyncOutboxUC';
import { FailoverRecoveryUC } from '../application/usecases/FailoverRecoveryUC';
import { loadFrontendConfig } from './config';

export function createTriviaController(): TriviaAppController {
  const config = loadFrontendConfig();
  const gateway = new HttpQuizGateway(config.nodes, {
    requestTimeoutMs: config.requestTimeoutMs,
    healthTimeoutMs: config.healthCheckTimeoutMs,
  });
  const local = new BrowserLocalStateStore(config.initialNodeIndex);
  const outbox = new IndexedDbOutboxRepo();
  const realtime = new WsRealtimeClient();

  const stored = local.load();
  gateway.setActiveNodeIndex(stored.activeNodeIndex);

  const manageQuiz = new ManageQuizClientUC(gateway);
  const joinAndAnswer = new JoinAndAnswerUC(gateway, outbox, local);
  const syncOutbox = new SyncOutboxUC(gateway, outbox);
  const failover = new FailoverRecoveryUC(gateway, local, syncOutbox, {
    checkIntervalMs: config.healthCheckIntervalMs,
    failureThreshold: config.failoverFailureThreshold,
  });

  return new TriviaAppController({
    gateway,
    manageQuiz,
    joinAndAnswer,
    syncOutbox,
    failover,
    outbox,
    local,
    realtime,
    reconnectBaseDelayMs: config.reconnectBaseDelayMs,
    reconnectMaxDelayMs: config.reconnectMaxDelayMs,
  });
}
