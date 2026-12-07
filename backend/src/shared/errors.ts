/**
 * Error genérico de servicio. No contiene lógica de ningún microservicio:
 * solo transporta código, estado HTTP y detalles serializables por la cola.
 */
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends ServiceError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 400);
  }
}

export class NotFoundError extends ServiceError {
  constructor(message: string) {
    super(message, 'NOT_FOUND', 404);
  }
}

export class ConflictError extends ServiceError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409);
  }
}

export class NotLeaderError extends ServiceError {
  constructor(
    message = 'Este nodo es pasivo; la escritura debe dirigirse al nodo activo',
    readonly leaderHint: { nodeId?: string; term?: number } = {},
  ) {
    super(message, 'NOT_LEADER', 409, { leaderHint });
  }
}

export function isServiceError(value: unknown): value is ServiceError {
  return value instanceof ServiceError;
}
