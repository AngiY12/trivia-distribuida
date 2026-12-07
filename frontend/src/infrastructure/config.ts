import type { NodeEndpoint } from '../application/ports';

export type { NodeEndpoint };

export interface FrontendConfig {
  nodes: NodeEndpoint[];
  initialNodeIndex: number;
}

function parseInitialIndex(value: unknown, nodeCount: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= nodeCount) return 0;
  return parsed;
}

export function loadFrontendConfig(): FrontendConfig {
  const inBrowser = typeof window !== 'undefined';
  const hostname = inBrowser ? window.location.hostname : 'localhost';
  const protocol = inBrowser && window.location.protocol === 'https:' ? 'https:' : 'http:';
  const localNode = (port: number): string => `${protocol}//${hostname}:${port}`;

  const nodes: NodeEndpoint[] = [
    {
      id: 'node1',
      baseUrl: (import.meta.env.VITE_NODE1_URL ?? localNode(4001)).replace(/\/$/, ''),
    },
    {
      id: 'node2',
      baseUrl: (import.meta.env.VITE_NODE2_URL ?? localNode(4002)).replace(/\/$/, ''),
    },
  ];

  return {
    nodes,
    initialNodeIndex: parseInitialIndex(import.meta.env.VITE_INITIAL_NODE_INDEX, nodes.length),
  };
}
