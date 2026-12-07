import type { DomainEventDto } from '../../../shared/messages';
import { QUEUE_TOPICS } from '../../../shared/messages';
import type { MessageQueue } from '../../../shared/message-queue/VirtualMessageQueue';
import type { SyncEventPublisher } from '../domain/SyncEventPublisher';

export class QueueSyncEventPublisher implements SyncEventPublisher {
  constructor(private readonly queue: MessageQueue) {}

  publish(event: DomainEventDto): Promise<void> {
    return this.queue.publish(QUEUE_TOPICS.domainEvents, event);
  }

  reset(events: DomainEventDto[], lastSeq: number): Promise<void> {
    return this.queue.publish(QUEUE_TOPICS.syncReset, { events, lastSeq });
  }
}
