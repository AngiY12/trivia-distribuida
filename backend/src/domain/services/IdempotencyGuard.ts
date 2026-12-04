/**
 * Guardia de idempotencia en memoria basada en eventId.
 * La fuente de verdad definitiva es la restricción UNIQUE(event_id) de SQLite;
 * esta guardia evita trabajo duplicado y es útil para tests de dominio.
 */
export class IdempotencyGuard {
  private readonly seen = new Set<string>();

  has(eventId: string): boolean {
    return this.seen.has(eventId);
  }

  /** Devuelve true solo la primera vez que se marca un eventId. */
  mark(eventId: string): boolean {
    if (this.seen.has(eventId)) return false;
    this.seen.add(eventId);
    return true;
  }

  seed(eventIds: Iterable<string>): void {
    for (const id of eventIds) this.seen.add(id);
  }

  size(): number {
    return this.seen.size;
  }
}
