export type ClusterRole = 'active' | 'passive';

export interface ClusterRolePort {
  nodeId(): string;
  role(): ClusterRole;
  term(): number;
  isLeader(): boolean;
}
