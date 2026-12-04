import { join } from 'node:path';

export type NodeRole = 'active' | 'passive';

export interface NodeConfig {
  nodeId: string;
  host: string;
  port: number;
  peerId: string;
  peerUrl: string;
  initialRole: NodeRole;
  dbPath: string;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  publicUrl: string;
}

function parseRole(value: string | undefined, fallback: NodeRole): NodeRole {
  return value === 'active' || value === 'passive' ? value : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): NodeConfig {
  const nodeId = env.NODE_ID ?? 'node1';
  const defaultPort = nodeId === 'node2' ? 4002 : 4001;
  const port = Number(env.PORT ?? defaultPort);
  const peerId = env.PEER_ID ?? (nodeId === 'node1' ? 'node2' : 'node1');
  const peerUrl =
    env.PEER_URL ?? (peerId === 'node2' ? 'http://localhost:4002' : 'http://localhost:4001');
  const initialRole = parseRole(env.ROLE, nodeId === 'node2' ? 'passive' : 'active');
  const dbPath = env.DB_PATH ?? join(process.cwd(), 'data', `${nodeId}.db`);

  return {
    nodeId,
    host: env.HOST ?? '0.0.0.0',
    port: Number.isFinite(port) ? port : defaultPort,
    peerId,
    peerUrl,
    initialRole,
    dbPath,
    heartbeatIntervalMs: Number(env.HEARTBEAT_INTERVAL_MS ?? 500),
    heartbeatTimeoutMs: Number(env.HEARTBEAT_TIMEOUT_MS ?? 1500),
    publicUrl: env.PUBLIC_URL ?? `http://localhost:${port}`,
  };
}
