export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly body: unknown = null,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

/**
 * Un error 4xx que no sea NOT_LEADER es terminal: reintentar el mismo
 * outbox no cambiará el resultado (p.ej. respuesta ya registrada o inválida).
 */
export function isTerminalGatewayError(error: unknown): boolean {
  if (!(error instanceof GatewayError)) return false;
  if (error.code === 'NOT_LEADER') return false;
  if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') return false;
  return error.status >= 400 && error.status < 500;
}
