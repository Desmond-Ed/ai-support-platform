import express, { Router } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/routes/index.js', () => {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });
  router.post('/auth/login', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  router.post('/auth/logout', (_req, res) => {
    res.status(204).send();
  });
  router.get('/ping', (_req, res) => {
    res.status(200).json({ pong: true });
  });
  return { router, routeMounts: [] };
});

import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { createRateLimiter } from '../src/middleware/rateLimit.js';

describe('rateLimit middleware', () => {
  it('allows requests up to max, sets RateLimit headers, and returns 429 when exceeded', async () => {
    let now = 1_000_000;
    const app = express();
    app.use(
      createRateLimiter({
        windowMs: 60_000,
        max: 2,
        now: () => now,
      }),
    );
    app.get('/ping', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const first = await request(app).get('/ping');
    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');

    const second = await request(app).get('/ping');
    expect(second.status).toBe(200);
    expect(second.headers['ratelimit-remaining']).toBe('0');

    const third = await request(app).get('/ping');
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.body).toEqual({
      error: { message: 'Too many requests, please try again later' },
    });

    // Window expiry resets quota.
    now += 60_001;
    const afterReset = await request(app).get('/ping');
    expect(afterReset.status).toBe(200);
    expect(afterReset.headers['ratelimit-remaining']).toBe('1');
  });

  it('isolates buckets by client IP and evicts oldest entries when maxEntries is reached', async () => {
    let now = 2_000_000;
    const app = express();
    app.set('trust proxy', 1);
    app.use(
      createRateLimiter({
        windowMs: 60_000,
        max: 1,
        maxEntries: 2,
        now: () => now,
      }),
    );
    app.get('/ping', (_req, res) => res.status(200).json({ ok: true }));
    app.use(errorHandler);

    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.1')).status).toBe(200);
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.1')).status).toBe(429);
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.2')).status).toBe(200);
    // Third distinct IP evicts the oldest active bucket so map size stays bounded.
    now += 100;
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.3')).status).toBe(200);
  });

  it('exempts /api/health and /api/auth/logout, isolates /api/auth headers/quota from /api, and returns 413/400 for oversized or malformed JSON', async () => {
    const app = createApp({
      enableRateLimit: true,
      rateLimitWindowMs: 60_000,
      rateLimitApiMax: 2,
      rateLimitAuthMax: 2,
    });

    // Health checks are never rate-limited.
    for (let i = 0; i < 5; i += 1) {
      const health = await request(app).get('/api/health');
      expect(health.status).toBe(200);
    }

    // Auth endpoints enforce their dedicated budget and preserve RateLimit-Limit headers.
    const firstLogin = await request(app).post('/api/auth/login').send({});
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.headers['ratelimit-limit']).toBe('2');
    expect(firstLogin.headers['ratelimit-remaining']).toBe('1');

    const secondLogin = await request(app).post('/api/auth/login').send({});
    expect(secondLogin.status).toBe(200);
    expect(secondLogin.headers['ratelimit-remaining']).toBe('0');

    expect((await request(app).post('/api/auth/login').send({})).status).toBe(429);

    // Auth traffic did not consume the general /api bucket.
    expect((await request(app).get('/api/ping')).status).toBe(200);
    expect((await request(app).get('/api/ping')).status).toBe(200);
    expect((await request(app).get('/api/ping')).status).toBe(429);

    // Logout and health remain accessible even after both /api/auth and /api buckets are exhausted.
    expect((await request(app).post('/api/auth/logout')).status).toBe(204);
    expect((await request(app).get('/api/health')).status).toBe(200);

    // Rate-limited request is rejected before body parsing even with oversized JSON.
    const huge = 'x'.repeat(1_100_000);
    const limitedBeforeParse = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: huge }));
    expect(limitedBeforeParse.status).toBe(429);

    // Malformed JSON on an allowed route returns 400 instead of 500.
    const malformed = await request(app)
      .post('/api/auth/logout')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: { message: 'Invalid JSON payload' },
    });

    // Oversized JSON (> 1mb) on an allowed route returns 413 instead of 500.
    const oversized = await request(app)
      .post('/api/auth/logout')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: huge }));
    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: { message: 'Request body too large' },
    });
  });
});
