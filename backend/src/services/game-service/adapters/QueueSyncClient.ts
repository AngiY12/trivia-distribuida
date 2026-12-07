import type {
  DomainEventDto,
  SyncAppendRequest,
  SyncAppendResponse,
  SyncEventsAllResponse,
  SyncEventsSinceRequest,
  SyncEventsSinceResponse,
  SyncHasEventRequest,
  SyncHasEventResponse,
  SyncLastSeqResponse,
  SyncStateResponse,
} from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import type { SyncAppendInput, SyncClient } from '../application/SyncClient';

export class QueueSyncClient implements SyncClient {
  constructor(private readonly queue: MessageQueue) {}

  async append(input: SyncAppendInput): Promise<DomainEventDto> {
    const request: SyncAppendRequest = {
      type: input.type,
      payload: input.payload,
      sessionId: input.sessionId,
      eventId: input.eventId,
    };
    const response = await this.queue.request<SyncAppendRequest, SyncAppendResponse>(
      QUEUE_TOPICS.syncAppend,
      request,
    );
    return response.event;
  }

  eventsSince(
    seq: number,
    sessionId?: string | null,
  ): Promise<SyncEventsSinceResponse> {
    return this.queue.request<SyncEventsSinceRequest, SyncEventsSinceResponse>(
      QUEUE_TOPICS.syncEventsSince,
      { seq, sessionId },
    );
  }

  eventsAll(): Promise<SyncEventsAllResponse> {
    return this.queue.request<Record<string, never>, SyncEventsAllResponse>(
      QUEUE_TOPICS.syncEventsAll,
      {},
    );
  }

  async lastSeq(): Promise<number> {
    const response = await this.queue.request<Record<string, never>, SyncLastSeqResponse>(
      QUEUE_TOPICS.syncLastSeq,
      {},
    );
    return response.lastSeq;
  }

  async hasEvent(eventId: string): Promise<boolean> {
    const response = await this.queue.request<SyncHasEventRequest, SyncHasEventResponse>(
      QUEUE_TOPICS.syncHasEvent,
      { eventId },
    );
    return response.exists;
  }

  state(): Promise<SyncStateResponse> {
    return this.queue.request<Record<string, never>, SyncStateResponse>(
      QUEUE_TOPICS.syncState,
      {},
    );
  }
}
