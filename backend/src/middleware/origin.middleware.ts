import type { NextFunction, Request, Response } from 'express';
import { getAllowedCorsOrigins } from '../config/cors.js';
import { AppError } from '../utils/AppError.js';

/**
 * Guards cookie-authenticated auth endpoints (/refresh, /logout) against
 * cross-site POST CSRF (F-03) when SameSite=None is used in production.
 */
export function requireAllowedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const allowedOrigins = getAllowedCorsOrigins();

  if (!origin || !allowedOrigins.includes(origin)) {
    next(new AppError('Origin not allowed', 403));
    return;
  }

  next();
}
