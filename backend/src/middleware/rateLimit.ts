import type { Request, RequestHandler } from 'express';
import { AppError } from '../utils/AppError.js';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
  skip?: (req: Request) => boolean;
  now?: () => number;
  maxEntries?: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const DEFAULT_MESSAGE = 'Too many requests, please try again later';
const DEFAULT_MAX_ENTRIES = 10_000;

export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const {
    windowMs,
    max,
    message = DEFAULT_MESSAGE,
    keyPrefix = 'rl',
    skip,
    now = () => Date.now(),
    maxEntries = DEFAULT_MAX_ENTRIES,
  } = options;

  const buckets = new Map<string, Bucket>();

  function pruneIfNeeded(currentTime: number): void {
    if (buckets.size < maxEntries) return;

    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= currentTime) {
        buckets.delete(key);
      }
    }

    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return (req, res, next) => {
    if (skip?.(req)) {
      next();
      return;
    }

    const currentTime = now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${clientIp}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= currentTime) {
      buckets.delete(key);
      pruneIfNeeded(currentTime);
      bucket = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(resetSeconds));
      next(new AppError(message, 429));
      return;
    }

    next();
  };
}
