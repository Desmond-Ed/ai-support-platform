import type { Request, RequestHandler } from 'express';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
  keyGenerator?: (req: Request) => string;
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

function expandIpv6(address: string): string[] | null {
  const withoutZone = address.split('%')[0]?.toLowerCase() ?? '';
  const doubleColonParts = withoutZone.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1]
    ? doubleColonParts[1].split(':')
    : [];

  if (doubleColonParts.length === 1) {
    if (left.length !== 8) return null;
    return left.map((part) => part.padStart(4, '0'));
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const full = [...left, ...Array<string>(missing).fill('0'), ...right];
  return full.map((part) => part.padStart(4, '0'));
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const value = (rawIp || 'unknown').trim();
  if (!value) return 'unknown';

  const mappedMatch = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(value);
  if (mappedMatch) {
    return mappedMatch[1];
  }

  if (value.includes(':')) {
    const groups = expandIpv6(value);
    if (groups && groups.length === 8) {
      return `${groups.slice(0, 4).join(':')}::/64`;
    }
  }

  return value;
}

export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const {
    windowMs,
    max,
    message = DEFAULT_MESSAGE,
    keyPrefix = 'rl',
    keyGenerator,
    skip,
    now = () => Date.now(),
    maxEntries = DEFAULT_MAX_ENTRIES,
  } = options;

  const buckets = new Map<string, Bucket>();

  function pruneExpired(currentTime: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= currentTime) {
        buckets.delete(key);
      }
    }
  }

  return (req, res, next) => {
    if (skip?.(req)) {
      next();
      return;
    }

    const currentTime = now();
    const rawKey = keyGenerator
      ? keyGenerator(req)
      : normalizeClientIp(req.ip || req.socket.remoteAddress);
    const key = `${keyPrefix}:${rawKey}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= currentTime) {
      if (bucket) {
        buckets.delete(key);
      }
      if (buckets.size >= maxEntries) {
        pruneExpired(currentTime);
      }
      if (buckets.size >= maxEntries) {
        // Fail closed rather than evicting live buckets so a flood cannot reset blocked keys.
        const retrySeconds = Math.max(1, Math.ceil(windowMs / 1000));
        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', '0');
        res.setHeader('RateLimit-Reset', String(retrySeconds));
        res.setHeader('Retry-After', String(retrySeconds));
        logger.warn('Rate limiter table full; rejecting new client key', {
          keyPrefix,
          method: req.method,
          path: req.originalUrl || req.path,
          activeBuckets: buckets.size,
        });
        next(new AppError(message, 429));
        return;
      }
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
      logger.warn('Rate limit exceeded', {
        keyPrefix,
        method: req.method,
        path: req.originalUrl || req.path,
      });
      next(new AppError(message, 429));
      return;
    }

    next();
  };
}
