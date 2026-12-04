import type { DomainEvent } from '../../domain/events/DomainEvent';
import type { SessionState } from '../../domain/session/SessionState';
import type { EventStore } from '../ports/EventStore';
import type { ClusterRolePort, ClusterRole } from '../ports/ClusterRolePort';
import type { SessionProjectionService } from '../services/SessionProjectionService';
import { NotFoundError } from '../errors';

export interface ResumeSessionResult {
  state: SessionState;
  events: DomainEvent[];
  lastSeq: number;
  nodeId: string;
  role: ClusterRole;
  term: number;
}

/**
 * Reanudación tras failover: devuelve el snapshot proyectado y los eventos
 * que el cliente no recibió (a partir de su lastReceivedSeq).
 */
export class ResumeSessionUseCase {
  constructor(
    private readonly store: EventStore,
    private readonly projection: SessionProjectionService,
    private readonly cluster: ClusterRolePort,
  ) {}

  execute(sessionId: string, sinceSeq = 0): ResumeSessionResult {
    const state = this.projection.get(sessionId) ?? this.projection.load(sessionId);
    if (!state) throw new NotFoundError('Sesión no encontrada');

    const events = this.store
      .getSince(Math.max(0, sinceSeq))
      .filter((event) => event.sessionId === sessionId);

    return {
      state,
      events,
      lastSeq: this.store.lastSeq(),
      nodeId: this.cluster.nodeId(),
      role: this.cluster.role(),
      term: this.cluster.term(),
    };
  }
}
