import type { ClusterRoleDto } from '../../shared/messages';

export interface SyncConfig {
  nodeId: string;
  peerId: string;
  peerUrl: string;
  initialRole: ClusterRoleDto;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  peerTimeoutMs: number;
}
