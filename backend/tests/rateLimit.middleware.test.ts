import express, { Router } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/controllers/conversation.controller.js', () => ({
  ConversationController: {
    list: vi.fn(),
    create: vi.fn(),
    handoff: vi.fn(),
    listMessages: vi.fn(),
    addMessage: vi.fn(),
    addAgentMessage: vi.fn(),
    markResolved: vi.fn(),
    submitFeedback: vi.fn(),
  },
}));
vi.mock('../src/routes/index.js', () => {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });
  router.post('/auth/login', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  router.post('/auth/refresh', (_req, res) => {
    res.status(200).json({ ok: true });
  });
  router.post('/auth/logout', (_req, res) => {
    res.status(204).send();
  });
  router.post('/knowledge', (req, res) => {
    res.status(201).json({ size: JSON.stringify(req.body).length });
  });
  router.get('/ping', (_req, res) => {
    res.status(200).json({ pong: true });
  });
  return { router, routeMounts: [] };
});

import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { createRateLimiter, normalizeClientIp } from '../src/middleware/rateLimit.js';
import { createChatMessageRateLimiter } from '../src/routes/conversation.routes.js';

describe('rateLimit middleware', () => {
  it('normalizes IPv4-mapped IPv6 and collapses IPv6 addresses to /64 prefixes (CR-03)', () => {
    expect(normalizeClientIp('::ffff:203.0.113.10')).toBe('203.0.113.10');
    expect(normalizeClientIp('2001:db8:abcd:1234::1')).toBe('2001:0db8:abcd:1234::/64');
    expect(normalizeClientIp('2001:db8:abcd:1234:ffff:ffff:ffff:ffff')).toBe(
      '2001:0db8:abcd:1234::/64',
    );
    expect(normalizeClientIp('::1')).toBe('0000:0000:0000:0000::/64');
  });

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

  it('fails closed when live buckets fill maxEntries so blocked IPs cannot be evicted (CR-03)', async () => {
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

    // Table is full of live buckets: a new IP fails closed instead of evicting 203.0.113.1.
    now += 100;
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.3')).status).toBe(429);
    // Blocked IP remains blocked (never reset by churn).
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.1')).status).toBe(429);

    // Once the window expires, expired entries are pruned and new requests succeed.
    now += 60_001;
    expect((await request(app).get('/ping').set('X-Forwarded-For', '203.0.113.3')).status).toBe(200);
  });

  it('shares a single bucket across distinct IPv6 hosts in the same /64 prefix (CR-03)', async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.use(createRateLimiter({ windowMs: 60_000, max: 1 }));
    app.get('/ping', (_req, res) => res.status(200).json({ ok: true }));
    app.use(errorHandler);

    expect(
      (await request(app).get('/ping').set('X-Forwarded-For', '2001:db8:abcd:1234::1')).status,
    ).toBe(200);
    expect(
      (await request(app).get('/ping').set('X-Forwarded-For', '2001:db8:abcd:1234::2')).status,
    ).toBe(429);
  });

  it('enforces per-user chat message rate limiting via createChatMessageRateLimiter (CR-05, R2-02)', async () => {
    const app = express();
    app.use((req, _res, next) => {
      const userId = req.header('x-test-user');
      if (userId) req.user = { id: userId, email: 'a@b.c', role: 'CUSTOMER' };
      next();
    });
    app.use(createChatMessageRateLimiter({ windowMs: 60_000, max: 1, enableInTest: true }));
    app.post('/messages', (_req, res) => res.status(201).json({ ok: true }));
    app.use(errorHandler);

    expect((await request(app).post('/messages').set('x-test-user', 'user-a')).status).toBe(201);
    expect((await request(app).post('/messages').set('x-test-user', 'user-a')).status).toBe(429);
    expect((await request(app).post('/messages').set('x-test-user', 'user-b')).status).toBe(201);
  });

  it('respects configurable trustProxy (CR-01), separates /refresh from /login (CR-04), and scopes 2.5mb JSON limit to POST /api/knowledge only (CR-02)', async () => {
    const app = createApp({
      enableRateLimit: true,
      trustProxy: 1,
      rateLimitWindowMs: 60_000,
      rateLimitApiMax: 2,
      rateLimitAuthMax: 2,
      rateLimitRefreshMax: 3,
    });

    // Health checks are never rate-limited.
    for (let i = 0; i < 4; i += 1) {
      expect((await request(app).get('/api/health')).status).toBe(200);
    }

    // /api/auth/login uses its own strict bucket (max=2).
    const firstLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.1')
      .send({});
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.headers['ratelimit-limit']).toBe('2');
    expect(
      (await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.1').send({}))
        .status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.1').send({}))
        .status,
    ).toBe(429);

    // /api/auth/refresh has its own separate bucket (max=3) even when /login is exhausted.
    const refresh1 = await request(app)
      .post('/api/auth/refresh')
      .set('X-Forwarded-For', '198.51.100.1');
    expect(refresh1.status).toBe(200);
    expect(refresh1.headers['ratelimit-limit']).toBe('3');
    expect(
      (await request(app).post('/api/auth/refresh').set('X-Forwarded-For', '198.51.100.1')).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/auth/refresh').set('X-Forwarded-For', '198.51.100.1')).status,
    ).toBe(200);
    expect(
      (await request(app).post('/api/auth/refresh').set('X-Forwarded-For', '198.51.100.1')).status,
    ).toBe(429);

    // Distinct client IP works because trustProxy=1 honors X-Forwarded-For.
    expect(
      (await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.2').send({}))
        .status,
    ).toBe(200);

    // Global JSON limit is 100kb on non-knowledge routes.
    const mediumPayload = 'x'.repeat(150_000);
    const rejectedOnStandard = await request(app)
      .post('/api/auth/logout')
      .set('X-Forwarded-For', '198.51.100.2')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: mediumPayload }));
    expect(rejectedOnStandard.status).toBe(413);
    expect(rejectedOnStandard.body).toEqual({
      error: { message: 'Request body too large' },
    });

    // POST /api/knowledge (including trailing slash) accepts payloads up to 2.5mb and rejects >2.5mb.
    const largeKnowledge = 'a'.repeat(500_000);
    const acceptedKnowledge = await request(app)
      .post('/api/knowledge/')
      .set('X-Forwarded-For', '198.51.100.3')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ content: largeKnowledge }));
    expect(acceptedKnowledge.status).toBe(201);

    const oversizedKnowledge = await request(app)
      .post('/api/knowledge')
      .set('X-Forwarded-For', '198.51.100.3')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ content: 'a'.repeat(2_700_000) }));
    expect(oversizedKnowledge.status).toBe(413);

    // Malformed JSON returns 400.
    const malformed = await request(app)
      .post('/api/auth/logout')
      .set('X-Forwarded-For', '198.51.100.3')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: { message: 'Invalid JSON payload' },
    });
  });

  it('ignores X-Forwarded-For when trustProxy is 0 (default) (CR-01)', async () => {
    const app = createApp({
      enableRateLimit: true,
      trustProxy: 0,
      rateLimitWindowMs: 60_000,
      rateLimitApiMax: 1,
    });

    expect(
      (await request(app).get('/api/ping').set('X-Forwarded-For', '198.51.100.10')).status,
    ).toBe(200);
    // Different spoofed X-Forwarded-For still hits the same local socket bucket.
    expect(
      (await request(app).get('/api/ping').set('X-Forwarded-For', '198.51.100.11')).status,
    ).toBe(429);
  });

  it('rate-limits POST /api/auth/logout under its own dedicated bucket (F-08)', async () => {
    const app = createApp({
      enableRateLimit: true,
      trustProxy: 1,
      rateLimitWindowMs: 60_000,
      rateLimitRefreshMax: 2,
    });

    expect(
      (await request(app).post('/api/auth/logout').set('X-Forwarded-For', '198.51.100.50')).status,
    ).toBe(204);
    expect(
      (await request(app).post('/api/auth/logout').set('X-Forwarded-For', '198.51.100.50')).status,
    ).toBe(204);
    expect(
      (await request(app).post('/api/auth/logout').set('X-Forwarded-For', '198.51.100.50')).status,
    ).toBe(429);
  });
});
