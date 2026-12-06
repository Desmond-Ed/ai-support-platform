import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { env } from './config/env.js';
import { getAllowedCorsOrigins } from './config/cors.js';
import { router } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';

export interface CreateAppOptions {
  enableRateLimit?: boolean;
  trustProxy?: number;
  rateLimitWindowMs?: number;
  rateLimitApiMax?: number;
  rateLimitAuthMax?: number;
  rateLimitRefreshMax?: number;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const trustProxy = options.trustProxy ?? env.TRUST_PROXY;
  if (trustProxy > 0) {
    app.set('trust proxy', trustProxy);
  }

  const corsOrigins = getAllowedCorsOrigins();

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true, // required for httpOnly refresh-token cookie
    }),
  );
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

  const enableRateLimit = options.enableRateLimit ?? env.NODE_ENV !== 'test';
  if (enableRateLimit) {
    const windowMs = options.rateLimitWindowMs ?? env.RATE_LIMIT_WINDOW_MS;
    app.use(
      '/api/auth/refresh',
      createRateLimiter({
        windowMs,
        max: options.rateLimitRefreshMax ?? env.RATE_LIMIT_REFRESH_MAX,
        keyPrefix: 'auth-refresh',
      }),
    );
    app.use(
      '/api/auth/logout',
      createRateLimiter({
        windowMs,
        max: options.rateLimitRefreshMax ?? env.RATE_LIMIT_REFRESH_MAX,
        keyPrefix: 'auth-logout',
      }),
    );
    app.use(
      '/api/auth',
      createRateLimiter({
        windowMs,
        max: options.rateLimitAuthMax ?? env.RATE_LIMIT_AUTH_MAX,
        keyPrefix: 'auth',
        skip: (req) => req.path === '/logout' || req.path === '/refresh',
      }),
    );
    app.use(
      '/api',
      createRateLimiter({
        windowMs,
        max: options.rateLimitApiMax ?? env.RATE_LIMIT_API_MAX,
        keyPrefix: 'api',
        skip: (req) =>
          req.path === '/health' || req.path === '/auth' || req.path.startsWith('/auth/'),
      }),
    );
  }

  app.use(compression());
  const standardJsonParser = express.json({ limit: '100kb' });
  const knowledgeJsonParser = express.json({ limit: '2.5mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && /^\/api\/knowledge\/?$/.test(req.path)) {
      knowledgeJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  });
  app.use(cookieParser());

  app.use('/api', router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
