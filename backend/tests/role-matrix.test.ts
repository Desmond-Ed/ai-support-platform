import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { RequestHandler } from 'express';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/controllers/admin.controller.js', () => ({
  AdminController: {
    listUsers: vi.fn(),
    updateUser: vi.fn(),
    listKnowledge: vi.fn(),
    getKnowledge: vi.fn(),
    moderateKnowledge: vi.fn(),
    retryKnowledgeIngestion: vi.fn(),
    listAuditLogs: vi.fn(),
  },
}));
vi.mock('../src/controllers/analytics.controller.js', () => ({
  AnalyticsController: {
    agentQueue: vi.fn(),
    overview: vi.fn(),
    timeseries: vi.fn(),
  },
}));
vi.mock('../src/controllers/auth.controller.js', () => ({
  AuthController: {
    register: vi.fn(),
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
  },
}));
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
vi.mock('../src/controllers/knowledge.controller.js', () => ({
  KnowledgeController: {
    list: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('../src/controllers/notification.controller.js', () => ({
  NotificationController: {
    list: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}));
vi.mock('../src/controllers/ticket.controller.js', () => ({
  TicketController: {
    list: vi.fn(),
    listForAgent: vi.fn(),
    updateAvailability: vi.fn(),
    create: vi.fn(),
    updateStatus: vi.fn(),
    assignAgent: vi.fn(),
  },
}));
vi.mock('../src/controllers/user.controller.js', () => ({
  UserController: {
    getMe: vi.fn(),
    updateMe: vi.fn(),
  },
}));

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { routeMounts, router } from '../src/routes/index.js';
import type { Role } from '../src/generated/prisma/client.js';
import { signAccessToken } from '../src/utils/jwt.js';

type RouteLayer = {
  path: string;
  methods: Record<string, boolean>;
  stack: Array<{ handle: RequestHandler }>;
};

type StackLayer = {
  name?: string;
  route?: RouteLayer;
  handle?: RequestHandler & { stack?: StackLayer[] };
};

type MatrixEntry = {
  public?: boolean;
  roles?: Role[];
  successStatus: number;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
};

type CollectedRoute = {
  key: string;
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  routeStack: Array<{ handle: RequestHandler }>;
};

const ROLES: Role[] = ['CUSTOMER', 'AGENT', 'ADMIN'];

const PUBLIC_ROUTES = [
  'GET /api/health',
  'POST /api/auth/register',
  'POST /api/auth/login',
  'POST /api/auth/refresh',
];

const matrix: Record<string, MatrixEntry> = {
  'GET /api/health': { public: true, successStatus: 200 },
  'POST /api/auth/register': {
    public: true,
    successStatus: 201,
    body: { email: 'matrix@example.com', password: 'Password123!', name: 'Matrix User' },
  },
  'POST /api/auth/login': {
    public: true,
    successStatus: 200,
    body: { email: 'matrix@example.com', password: 'Password123!' },
  },
  'POST /api/auth/refresh': {
    public: true,
    successStatus: 200,
    headers: { Origin: 'http://localhost:5173' },
  },
  'POST /api/auth/logout': {
    public: true,
    successStatus: 204,
    headers: { Origin: 'http://localhost:5173' },
  },
  'POST /api/auth/logout-all': { roles: ROLES, successStatus: 204 },

  'GET /api/admin/users': { roles: ['ADMIN'], successStatus: 200 },
  'PATCH /api/admin/users/:id': {
    roles: ['ADMIN'],
    successStatus: 200,
    body: { isActive: true },
  },
  'GET /api/admin/knowledge': { roles: ['ADMIN'], successStatus: 200 },
  'GET /api/admin/knowledge/:id': { roles: ['ADMIN'], successStatus: 200 },
  'PATCH /api/admin/knowledge/:id/moderation': {
    roles: ['ADMIN'],
    successStatus: 200,
    body: { action: 'APPROVE', expectedVersion: 0 },
  },
  'POST /api/admin/knowledge/:id/retry': {
    roles: ['ADMIN'],
    successStatus: 202,
    body: { expectedVersion: 0 },
  },
  'GET /api/admin/audit-logs': { roles: ['ADMIN'], successStatus: 200 },

  'GET /api/analytics/agent-queue': { roles: ['AGENT', 'ADMIN'], successStatus: 200 },
  'GET /api/analytics/overview': { roles: ['ADMIN'], successStatus: 200 },
  'GET /api/analytics/timeseries': { roles: ['ADMIN'], successStatus: 200 },

  'GET /api/users/me': { roles: ROLES, successStatus: 200 },
  'PATCH /api/users/me': { roles: ROLES, successStatus: 200, body: { name: 'Matrix User' } },

  'GET /api/conversations': { roles: ROLES, successStatus: 200 },
  'POST /api/conversations': { roles: ROLES, successStatus: 201 },
  'GET /api/conversations/:id/messages': { roles: ROLES, successStatus: 200 },
  'POST /api/conversations/:id/handoff': { roles: ROLES, successStatus: 200 },
  'POST /api/conversations/:id/resolve': {
    roles: ['CUSTOMER'],
    successStatus: 200,
    body: {},
  },
  'POST /api/conversations/:id/messages': {
    roles: ROLES,
    successStatus: 201,
    body: { content: 'Matrix message' },
  },
  'POST /api/conversations/:id/feedback': {
    roles: ['CUSTOMER'],
    successStatus: 200,
    body: { rating: 5 },
  },
  'POST /api/conversations/:id/agent-messages': {
    roles: ['AGENT', 'ADMIN'],
    successStatus: 201,
    body: { content: 'Matrix agent message' },
  },

  'GET /api/knowledge': { roles: ROLES, successStatus: 200 },
  'POST /api/knowledge': {
    roles: ROLES,
    successStatus: 201,
    body: { title: 'Matrix document', content: 'Matrix content', sourceType: 'MANUAL' },
  },

  'GET /api/notifications': { roles: ROLES, successStatus: 200 },
  'PATCH /api/notifications/read-all': { roles: ROLES, successStatus: 200 },
  'PATCH /api/notifications/:id/read': { roles: ROLES, successStatus: 200 },

  'GET /api/tickets': { roles: ROLES, successStatus: 200 },
  'POST /api/tickets': {
    roles: ROLES,
    successStatus: 201,
    body: { conversationId: 'matrix-conversation', subject: 'Matrix ticket' },
  },
  'PATCH /api/tickets/availability': {
    roles: ['AGENT', 'ADMIN'],
    successStatus: 200,
    body: { status: 'AVAILABLE' },
  },
  'GET /api/tickets/agent': { roles: ['AGENT', 'ADMIN'], successStatus: 200 },
  'PATCH /api/tickets/:id/status': {
    roles: ['AGENT', 'ADMIN'],
    successStatus: 200,
    body: { status: 'IN_PROGRESS' },
  },
  'PATCH /api/tickets/:id/assign': {
    roles: ['AGENT', 'ADMIN'],
    successStatus: 200,
    body: { agentId: 'matrix-agent' },
  },
};

function collectRoutes(): CollectedRoute[] {
  const stack = (router as unknown as { stack: StackLayer[] }).stack;
  const mountLayers = stack.filter((layer) => layer.name === 'router' && layer.handle?.stack);
  const routes: CollectedRoute[] = [];

  mountLayers.forEach((mount, index) => {
    const prefix = routeMounts[index]?.path ?? `/unknown-mount-${index}`;
    for (const layer of mount.handle?.stack ?? []) {
      if (!layer.route) continue;
      const suffix = layer.route.path === '/' ? '' : layer.route.path;
      for (const method of Object.keys(layer.route.methods)) {
        routes.push({
          key: `${method.toUpperCase()} /api${prefix}${suffix}`,
          method: method.toUpperCase() as CollectedRoute['method'],
          path: `/api${prefix}${suffix}`,
          routeStack: layer.route.stack,
        });
      }
    }
  });

  return routes;
}

const routes = collectRoutes();

for (const route of routes) {
  const status = matrix[route.key]?.successStatus ?? 599;
  const terminal = route.routeStack[route.routeStack.length - 1];
  if (terminal) {
    terminal.handle = (_req, res) => {
      res.status(status).end();
    };
  }
}

const app = createApp();

const tokens: Record<Role, string> = {
  CUSTOMER: signAccessToken({ sub: 'matrix-customer', role: 'CUSTOMER' }),
  AGENT: signAccessToken({ sub: 'matrix-agent', role: 'AGENT' }),
  ADMIN: signAccessToken({ sub: 'matrix-admin', role: 'ADMIN' }),
};

function concretePath(path: string): string {
  return path.replace(':id', 'matrix-id');
}

function expectedStatus(entry: MatrixEntry, role: 'anonymous' | Role): number {
  if (entry.public) return entry.successStatus;
  if (role === 'anonymous') return 401;
  return entry.roles?.includes(role) ? entry.successStatus : 403;
}

async function send(
  method: CollectedRoute['method'],
  path: string,
  token?: string,
  body?: unknown,
  query?: Record<string, string>,
  headers?: Record<string, string>,
) {
  const agent = request(app);
  let req =
    method === 'GET' ? agent.get(path) : method === 'POST' ? agent.post(path) : agent.patch(path);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      req = req.set(key, value);
    }
  }
  if (query) req = req.query(query);
  if (body !== undefined) req = req.send(body as object);
  return req;
}

describe('role matrix', () => {
  it('builds the route list from the Express router stack', () => {
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((route) => route.path.startsWith('/api'))).toBe(true);
  });

  it('covers every registered route and has no stale entries', () => {
    const registered = new Set(routes.map((route) => route.key));
    const missing = routes
      .filter((route) => !matrix[route.key])
      .map((route) => `${route.method} ${route.path}`);
    const stale = Object.keys(matrix).filter((key) => !registered.has(key));

    expect(missing, `Routes missing from the role matrix:\n${missing.join('\n')}`).toEqual([]);
    expect(stale, `Matrix entries with no registered route:\n${stale.join('\n')}`).toEqual([]);
  });

  it('lists the public routes explicitly', () => {
    for (const key of PUBLIC_ROUTES) {
      expect(matrix[key]?.public, `${key} must be marked public`).toBe(true);
    }
  });

  for (const route of routes) {
    const entry = matrix[route.key];
    it(`${route.method} ${route.path}`, async () => {
      const path = concretePath(route.path);
      const cases: Array<{ role: 'anonymous' | Role; token?: string }> = [
        { role: 'anonymous' },
        ...ROLES.map((role) => ({ role, token: tokens[role] })),
      ];

      for (const testCase of cases) {
        const response = await send(
          route.method,
          path,
          testCase.token,
          entry?.body,
          entry?.query,
          entry?.headers,
        );
        const expected = entry ? expectedStatus(entry, testCase.role) : 599;
        expect(
          response.status,
          `${testCase.role} on ${route.method} ${route.path}`,
        ).toBe(expected);
      }
    });
  }
});

describe('client-supplied role fields', () => {
  const bodyRoutes = routes.filter((route) => matrix[route.key]?.body !== undefined);

  for (const route of bodyRoutes) {
    const entry = matrix[route.key];
    it(`${route.method} ${route.path} ignores role`, async () => {
      const path = concretePath(route.path);
      for (const role of ROLES) {
        const response = await send(route.method, path, tokens[role], {
          ...entry?.body,
          role: 'ADMIN',
        });
        expect(response.status, `${role} on ${route.method} ${route.path}`).toBe(
          expectedStatus(entry, role),
        );
      }
    });
  }
});

describe('expired and malformed access tokens', () => {
  const protectedSamples = [
    'GET /api/users/me',
    'GET /api/conversations',
    'GET /api/admin/users',
    'GET /api/notifications',
    'PATCH /api/tickets/availability',
  ];

  const expiredToken = jwt.sign(
    { sub: 'expired-user', role: 'CUSTOMER' },
    env.JWT_ACCESS_SECRET,
    { algorithm: 'HS256', expiresIn: '-1s' },
  );

  for (const key of protectedSamples) {
    const route = routes.find((candidate) => candidate.key === key);
    if (!route) continue;

    it(`${key} rejects an expired token`, async () => {
      const response = await send(route.method, concretePath(route.path), expiredToken);
      expect(response.status).toBe(401);
    });

    it(`${key} rejects a malformed token`, async () => {
      const response = await send(route.method, concretePath(route.path), 'not-a-jwt');
      expect(response.status).toBe(401);
    });
  }
});
