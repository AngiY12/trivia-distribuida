import type { DomainEvent } from '../../domain/events/DomainEvent';
import type { RealtimePublisher } from '../ports/RealtimePublisher';

export type EventListener = (event: DomainEvent) => void;

/**
 * Bus de eventos en proceso. Alimenta los WebSockets de cada nodo.
 */
export class EventBus implements RealtimePublisher {
  private readonly listeners = new Set<EventListener>();

  publish(event: DomainEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Un suscriptor defectuoso no debe romper el flujo de escritura.
      }
    }
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  listenerCount(): number {
    return this.listeners.size;
  }
}
