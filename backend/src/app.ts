import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { env } from './config/env.js';
import { router } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';

export interface CreateAppOptions {
  enableRateLimit?: boolean;
  rateLimitWindowMs?: number;
  rateLimitApiMax?: number;
  rateLimitAuthMax?: number;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  const corsOrigins = [
    ...env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    ...(env.NODE_ENV === 'development' ? ['http://localhost:8080'] : []),
  ];

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true, // required for httpOnly refresh-token cookie
    }),
  );

  const enableRateLimit = options.enableRateLimit ?? env.NODE_ENV !== 'test';
  if (enableRateLimit) {
    const windowMs = options.rateLimitWindowMs ?? env.RATE_LIMIT_WINDOW_MS;
    app.use(
      '/api/auth',
      createRateLimiter({
        windowMs,
        max: options.rateLimitAuthMax ?? env.RATE_LIMIT_AUTH_MAX,
        keyPrefix: 'auth',
        skip: (req) => req.path === '/logout',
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
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

  app.use('/api', router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
