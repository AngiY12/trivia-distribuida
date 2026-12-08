import type {
  DomainEventDto,
  EventTypeDto,
  SyncEventsAllResponse,
  SyncEventsSinceResponse,
  SyncStateResponse,
} from '../../../shared/messages';

export interface SyncAppendInput {
  type: EventTypeDto;
  payload: Record<string, unknown>;
  sessionId: string | null;
  eventId?: string;
}

/**
 * Puerto de integración de game-service con sync-service.
 * Toda llamada se resuelve por Request/Reply en la cola virtual.
 */
export interface SyncClient {
  append(input: SyncAppendInput): Promise<DomainEventDto>;
  eventsSince(seq: number, sessionId?: string | null): Promise<SyncEventsSinceResponse>;
  eventsAll(): Promise<SyncEventsAllResponse>;
  lastSeq(): Promise<number>;
  hasEvent(eventId: string): Promise<boolean>;
  state(): Promise<SyncStateResponse>;
}
