import type { DomainEventDto } from '../../../shared/messages';

export interface SyncEventPublisher {
  publish(event: DomainEventDto): Promise<void>;
  reset(events: DomainEventDto[], lastSeq: number): Promise<void>;
}
