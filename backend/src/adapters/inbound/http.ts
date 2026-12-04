import type { NextFunction, Request, Response } from 'express';
import { ApplicationError, NotLeaderError } from '../../application/errors';
import type { Logger } from '../../application/ports/Logger';

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function createErrorHandler(logger: Logger) {
  return (error: unknown, _req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof ApplicationError) {
      if (error.status >= 500) {
        logger.error('Error de aplicación', { code: error.code, message: error.message });
      }
      const body: Record<string, unknown> = {
        error: error.code,
        message: error.message,
      };
      if (error instanceof NotLeaderError) {
        body.leaderHint = error.leaderHint;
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
