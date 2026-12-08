export class IdempotencyGuard {
  private readonly seen = new Set<string>();

  has(eventId: string): boolean {
    return this.seen.has(eventId);
  }

  mark(eventId: string): boolean {
    if (this.seen.has(eventId)) return false;
    this.seen.add(eventId);
    return true;
  }

  seed(eventIds: Iterable<string>): void {
    for (const id of eventIds) this.seen.add(id);
  }

  clear(): void {
    this.seen.clear();
  }

  size(): number {
    return this.seen.size;
  }
}
