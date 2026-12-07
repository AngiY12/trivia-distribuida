import type { DomainEventDto } from '../../../shared/messages';

export interface SyncEventStore {
  append(event: DomainEventDto): void;
  appendMany(events: DomainEventDto[]): void;
  replaceAll(events: DomainEventDto[]): void;
  lastSeq(): number;
  getSince(seq: number): DomainEventDto[];
  all(): DomainEventDto[];
  hasEvent(eventId: string): boolean;
  getByEventId(eventId: string): DomainEventDto | null;
  truncateAfter(seq: number): void;
  listSessionIds(): string[];
  count(): number;
}
