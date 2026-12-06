import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: { message: `Route not found: ${req.method} ${req.path}` } });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: 'Validation failed', details: err.flatten() } });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: { message: err.message } });
    return;
  }

  if (typeof err === 'object' && err !== null && 'type' in err) {
    const bodyError = err as { type?: string };
    if (bodyError.type === 'entity.too.large') {
      res.status(413).json({ error: { message: 'Request body too large' } });
      return;
    }
    if (bodyError.type === 'entity.parse.failed') {
      res.status(400).json({ error: { message: 'Invalid JSON payload' } });
      return;
    }
  }

  // Map other exposed 4xx parser/client errors (e.g. 415 encoding.unsupported,
  // 415 charset.unsupported, 400 request.aborted) without falling through to 500 (F-09).
  if (typeof err === 'object' && err !== null && 'expose' in err) {
    const clientError = err as {
      expose?: boolean;
      status?: number;
      statusCode?: number;
      message?: string;
    };
    const status =
      typeof clientError.status === 'number'
        ? clientError.status
        : typeof clientError.statusCode === 'number'
          ? clientError.statusCode
          : undefined;
    if (clientError.expose === true && status !== undefined && status >= 400 && status < 500) {
      res.status(status).json({
        error: { message: clientError.message || 'Bad request' },
      });
      return;
    }
  }

  const message = err instanceof Error ? err.message : 'Unknown error';
  const stack = err instanceof Error ? err.stack : undefined;
  logger.error('Unhandled error', { message, stack, path: req.path });

  res.status(500).json({
    error: {
      message: env.NODE_ENV === 'production' ? 'Internal server error' : message,
    },
  });
}
