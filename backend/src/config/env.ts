import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(1, 'JWT_ACCESS_SECRET is required'),
  JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET is required'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  KNOWLEDGE_INGESTION_ATTEMPTS: z.coerce.number().int().min(1).max(4).default(4),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_API_MAX: z.coerce.number().int().min(1).default(300),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(30),
  RATE_LIMIT_REFRESH_MAX: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_CHAT_MAX: z.coerce.number().int().min(1).default(30),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

  CORS_ORIGIN: z.string().default('http://localhost:8080,http://localhost:5173'),
});

// Fail fast: the app should not boot with a missing/invalid config.
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  console.error(parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration. See errors above.');
}

export const env = parsed.data;
