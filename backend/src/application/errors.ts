export class ApplicationError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends ApplicationError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 400);
  }
}

export class NotFoundError extends ApplicationError {
  constructor(message: string) {
    super(message, 'NOT_FOUND', 404);
  }
}

export class ConflictError extends ApplicationError {
  constructor(message: string) {
    super(message, 'CONFLICT', 409);
  }
}

export class NotLeaderError extends ApplicationError {
  constructor(
    message = 'Este nodo es pasivo; la escritura debe dirigirse al nodo activo',
    readonly leaderHint: { nodeId?: string; term?: number } = {},
  ) {
    super(message, 'NOT_LEADER', 409);
  }
}
