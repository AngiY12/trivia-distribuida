import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { ServiceError } from './errors';
import type { Logger } from './logging/Logger';

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof ServiceError) {
      if (error.status >= 500) {
        logger.error('Error de servicio', { code: error.code, message: error.message });
      }
      const body: Record<string, unknown> = {
        error: error.code,
        message: error.message,
      };
      if (error.code === 'NOT_LEADER') {
        const details = error.details as { leaderHint?: unknown } | undefined;
        if (details?.leaderHint) body.leaderHint = details.leaderHint;
      }
      res.status(error.status).json(body);
      return;
    }

    logger.error('Error no controlado', {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: 'Error interno del servidor',
    });
  };
}
