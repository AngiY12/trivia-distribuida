import type { ClusterRoleDto } from '../../../shared/messages';

export interface ClusterRolePort {
  nodeId(): string;
  role(): ClusterRoleDto;
  term(): number;
  isLeader(): boolean;
}
