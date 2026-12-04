import type { DomainEvent } from '../../domain/events/DomainEvent';

export interface RealtimePublisher {
  publish(event: DomainEvent): void;
}
