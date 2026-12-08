import { join } from 'node:path';

export type NodeRole = 'active' | 'passive';

export interface NodeConfig {
  nodeId: string;
  host: string;
  port: number;
  peerId: string;
  peerUrl: string;
  initialRole: NodeRole;
  dbDir: string;
  quizDbPath: string;
  gameDbPath: string;
  syncDbPath: string;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  peerTimeoutMs: number;
  publicUrl: string;
}

function parseRole(value: string | undefined, fallback: NodeRole): NodeRole {
  return value === 'active' || value === 'passive' ? value : fallback;
}

function parsePositiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): NodeConfig {
  const nodeId = env.NODE_ID ?? 'node1';
  const defaultPort = nodeId === 'node2' ? 4002 : 4001;
  const port = Number(env.PORT ?? defaultPort);
  const peerId = env.PEER_ID ?? (nodeId === 'node1' ? 'node2' : 'node1');
  const peerUrl =
    env.PEER_URL ?? (peerId === 'node2' ? 'http://localhost:4002' : 'http://localhost:4001');
  const initialRole = parseRole(env.ROLE, nodeId === 'node2' ? 'passive' : 'active');
  const dbDir = env.DB_DIR ?? join(process.cwd(), 'data');

  return {
    nodeId,
    host: env.HOST ?? '0.0.0.0',
    port: Number.isFinite(port) ? port : defaultPort,
    peerId,
    peerUrl,
    initialRole,
    dbDir,
    quizDbPath: env.QUIZ_DB_PATH ?? join(dbDir, `${nodeId}-quiz.db`),
    gameDbPath: env.GAME_DB_PATH ?? join(dbDir, `${nodeId}-game.db`),
    syncDbPath: env.SYNC_DB_PATH ?? env.DB_PATH ?? join(dbDir, `${nodeId}-sync.db`),
    heartbeatIntervalMs: parsePositiveNumber(env.HEARTBEAT_INTERVAL_MS, 1000),
    heartbeatTimeoutMs: parsePositiveNumber(env.HEARTBEAT_TIMEOUT_MS, 5000),
    peerTimeoutMs: parsePositiveNumber(env.PEER_TIMEOUT_MS, 2500),
    publicUrl: env.PUBLIC_URL ?? `http://localhost:${port}`,
  };
}
