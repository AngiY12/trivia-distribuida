import type { DomainEvent } from '../../domain/events/DomainEvent';

export interface StoredEvent extends DomainEvent {}

/**
 * Puerto de salida del log de eventos append-only.
 * La secuencia (`seq`) la asigna únicamente el líder.
 */
export interface EventStore {
  append(event: DomainEvent): void;
  appendMany(events: DomainEvent[]): void;
  /** Reemplaza todo el log (usado por reconciliación de seguidor). */
  replaceAll(events: DomainEvent[]): void;
  lastSeq(): number;
  getSince(seq: number): DomainEvent[];
  all(): DomainEvent[];
  hasEvent(eventId: string): boolean;
  truncateAfter(seq: number): void;
  listSessionIds(): string[];
  count(): number;
}
