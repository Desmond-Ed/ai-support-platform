import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/controllers/auth.controller.js', () => ({
  AuthController: {
    register: vi.fn((_req, res) => res.status(201).json({ ok: true })),
    login: vi.fn((_req, res) => res.status(200).json({ ok: true })),
    refresh: vi.fn((_req, res) => res.status(200).json({ accessToken: 'new-token' })),
    logout: vi.fn((_req, res) => res.status(204).send()),
    logoutAll: vi.fn((_req, res) => res.status(204).send()),
  },
}));

import { requireAllowedOrigin } from '../src/middleware/origin.middleware.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { authRouter } from '../src/routes/auth.routes.js';

function buildGuardApp() {
  const app = express();
  app.post('/guarded', requireAllowedOrigin, (_req, res) => {
    res.status(200).json({ ok: true });
  });
  app.use('/api/auth', authRouter);
  app.use(errorHandler);
  return app;
}

describe('requireAllowedOrigin middleware (F-03)', () => {
  it('allows requests with an allowlisted Origin header', async () => {
    const res = await request(buildGuardApp())
      .post('/guarded')
      .set('Origin', 'http://localhost:5173');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('rejects requests missing the Origin header with 403', async () => {
    const res = await request(buildGuardApp()).post('/guarded');
    expect(res.status).toBe(403);
    expect(res.body.error?.message).toBe('Origin not allowed');
  });

  it('rejects requests with an untrusted or spoofed Origin with 403', async () => {
    for (const badOrigin of ['https://evil.example', 'null', 'http://localhost:5173.evil.example']) {
      const res = await request(buildGuardApp()).post('/guarded').set('Origin', badOrigin);
      expect(res.status, `Origin=${badOrigin}`).toBe(403);
      expect(res.body.error?.message).toBe('Origin not allowed');
    }
  });

  it('guards POST /api/auth/refresh and POST /api/auth/logout on the real auth router', async () => {
    const app = buildGuardApp();

    const refreshNoOrigin = await request(app).post('/api/auth/refresh');
    expect(refreshNoOrigin.status).toBe(403);
    expect(refreshNoOrigin.body.error?.message).toBe('Origin not allowed');

    const refreshBadOrigin = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'https://evil.example');
    expect(refreshBadOrigin.status).toBe(403);

    const refreshGoodOrigin = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'http://localhost:5173');
    expect(refreshGoodOrigin.status).toBe(200);

    const logoutNoOrigin = await request(app).post('/api/auth/logout');
    expect(logoutNoOrigin.status).toBe(403);
    expect(logoutNoOrigin.body.error?.message).toBe('Origin not allowed');

    const logoutBadOrigin = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example');
    expect(logoutBadOrigin.status).toBe(403);

    const logoutGoodOrigin = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173');
    expect(logoutGoodOrigin.status).toBe(204);
  });
});
