import type { NodeEndpoint } from '../application/ports';

export type { NodeEndpoint };

export interface FrontendConfig {
  nodes: NodeEndpoint[];
  initialNodeIndex: number;
  requestTimeoutMs: number;
  healthCheckIntervalMs: number;
  healthCheckTimeoutMs: number;
  failoverFailureThreshold: number;
}

function parseInitialIndex(value: unknown, nodeCount: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= nodeCount) return 0;
  return parsed;
}

function parsePositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function loadFrontendConfig(): FrontendConfig {
  const inBrowser = typeof window !== 'undefined';
  const hostname = inBrowser ? window.location.hostname : 'localhost';
  const protocol = inBrowser && window.location.protocol === 'https:' ? 'https:' : 'http:';
  const localNode = (port: number): string => `${protocol}//${hostname}:${port}`;

  const configuredUrl = (value: unknown, fallback: string): string => {
    const configured = typeof value === 'string' ? value.trim() : '';
    return (configured || fallback).replace(/\/$/, '');
  };

  const nodes: NodeEndpoint[] = [
    {
      id: 'node1',
      baseUrl: configuredUrl(import.meta.env.VITE_NODE1_URL, localNode(4001)),
    },
    {
      id: 'node2',
      baseUrl: configuredUrl(import.meta.env.VITE_NODE2_URL, localNode(4002)),
    },
  ];

  return {
    nodes,
    initialNodeIndex: parseInitialIndex(import.meta.env.VITE_INITIAL_NODE_INDEX, nodes.length),
    requestTimeoutMs: parsePositiveInt(import.meta.env.VITE_REQUEST_TIMEOUT_MS, 4000),
    healthCheckIntervalMs: parsePositiveInt(
      import.meta.env.VITE_HEALTH_CHECK_INTERVAL_MS,
      2000,
    ),
    healthCheckTimeoutMs: parsePositiveInt(
      import.meta.env.VITE_HEALTH_CHECK_TIMEOUT_MS,
      2500,
    ),
    failoverFailureThreshold: parsePositiveInt(
      import.meta.env.VITE_FAILOVER_FAILURE_THRESHOLD,
      3,
    ),
  };
}
