import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

vi.mock('../../src/queues/topicQueue.js', () => ({
  topicClassificationQueue: { add: vi.fn() },
  enqueueConversationClassification: vi.fn().mockResolvedValue(undefined),
  startTopicClassificationWorker: vi.fn(),
}));
vi.mock('../../src/queues/knowledgeQueue.js', () => ({
  knowledgeIngestionJobOptions: {},
  knowledgeIngestionQueue: { add: vi.fn() },
  knowledgeIngestionJobId: (documentId: string, attempt: number) =>
    `${documentId}-${attempt}`,
  getKnowledgeIngestionJobState: vi.fn().mockResolvedValue(null),
  startKnowledgeIngestionWorker: vi.fn(),
}));

import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/db.js';
import type { Role } from '../../src/generated/prisma/client.js';
import { signAccessToken } from '../../src/utils/jwt.js';

const app: Express = createApp();
const createdUserIds: string[] = [];

function tokenFor(userId: string, role: Role): string {
  return signAccessToken({ sub: userId, role });
}

async function createUser(role: Role): Promise<{ id: string; token: string }> {
  const user = await prisma.user.create({
    data: {
      email: `authz-${role.toLowerCase()}-${randomUUID()}@example.com`,
      name: `Authorization ${role}`,
      passwordHash: 'not-used-in-integration-tests',
      role,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, token: tokenFor(user.id, role) };
}

let customerA: { id: string; token: string };
let customerB: { id: string; token: string };
let agent1: { id: string; token: string };
let agent2: { id: string; token: string };
let admin: { id: string; token: string };

let conversationA: string;
let conversationB: string;
let ticketA: string;
let ticketB: string;
let notificationA: string;
let notificationB: string;

beforeAll(async () => {
  await prisma.$queryRaw`SELECT 1`;

  [customerA, customerB, agent1, agent2, admin] = await Promise.all([
    createUser('CUSTOMER'),
    createUser('CUSTOMER'),
    createUser('AGENT'),
    createUser('AGENT'),
    createUser('ADMIN'),
  ]);

  const convA = await prisma.conversation.create({
    data: { customerId: customerA.id, agentId: agent1.id, status: 'WITH_AGENT' },
  });
  const convB = await prisma.conversation.create({
    data: { customerId: customerB.id, agentId: agent2.id, status: 'WITH_AGENT' },
  });
  conversationA = convA.id;
  conversationB = convB.id;

  const ticketARecord = await prisma.ticket.create({
    data: {
      conversationId: conversationA,
      customerId: customerA.id,
      subject: `Authorization ticket A ${randomUUID()}`,
    },
  });
  const ticketBRecord = await prisma.ticket.create({
    data: {
      conversationId: conversationB,
      customerId: customerB.id,
      subject: `Authorization ticket B ${randomUUID()}`,
    },
  });
  ticketA = ticketARecord.id;
  ticketB = ticketBRecord.id;

  await prisma.ticketAssignment.create({
    data: { ticketId: ticketA, agentId: agent1.id },
  });
  await prisma.ticketAssignment.create({
    data: { ticketId: ticketB, agentId: agent2.id },
  });

  const notifA = await prisma.notification.create({
    data: { userId: customerA.id, type: 'TICKET_CREATED', payload: { message: 'For A' } },
  });
  const notifB = await prisma.notification.create({
    data: { userId: customerB.id, type: 'TICKET_CREATED', payload: { message: 'For B' } },
  });
  notificationA = notifA.id;
  notificationB = notifB.id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});

describe('customer conversation ownership (404 convention)', () => {
  it('cannot read another customer conversation messages', async () => {
    const response = await request(app)
      .get(`/api/conversations/${conversationB}/messages`)
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(404);
  });

  it('cannot post to, hand off, resolve, or rate another customer conversation', async () => {
    const postMessage = await request(app)
      .post(`/api/conversations/${conversationB}/messages`)
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ content: 'Not mine' });
    expect(postMessage.status).toBe(404);

    const handoff = await request(app)
      .post(`/api/conversations/${conversationB}/handoff`)
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(handoff.status).toBe(404);

    const resolve = await request(app)
      .post(`/api/conversations/${conversationB}/resolve`)
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({});
    expect(resolve.status).toBe(404);

    const feedback = await request(app)
      .post(`/api/conversations/${conversationB}/feedback`)
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ rating: 5 });
    expect(feedback.status).toBe(404);
  });

  it('can read its own conversation messages', async () => {
    const response = await request(app)
      .get(`/api/conversations/${conversationA}/messages`)
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(200);
  });
});

describe('customer ticket ownership', () => {
  it('lists only its own tickets', async () => {
    const response = await request(app)
      .get('/api/tickets')
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(200);
    const ids = (response.body.tickets as Array<{ id: string }>).map((ticket) => ticket.id);
    expect(ids).toContain(ticketA);
    expect(ids).not.toContain(ticketB);
  });

  it('cannot modify another customer ticket (403 role block)', async () => {
    const response = await request(app)
      .patch(`/api/tickets/${ticketB}/status`)
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ status: 'CLOSED' });
    expect(response.status).toBe(403);
  });

  it('cannot create a ticket against another customer conversation (404)', async () => {
    const response = await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ conversationId: conversationB, subject: 'Cross-customer ticket' });
    expect(response.status).toBe(404);
  });
});

describe('customer notification ownership', () => {
  it('lists only its own notifications', async () => {
    const response = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(200);
    const ids = (response.body.notifications as Array<{ id: string }>).map((item) => item.id);
    expect(ids).toContain(notificationA);
    expect(ids).not.toContain(notificationB);
  });

  it('cannot mark another customer notification read (404)', async () => {
    const response = await request(app)
      .patch(`/api/notifications/${notificationB}/read`)
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(404);
  });

  it('mark-all only affects the authenticated customer', async () => {
    const response = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${customerA.token}`);
    expect(response.status).toBe(200);

    const other = await prisma.notification.findUniqueOrThrow({ where: { id: notificationB } });
    expect(other.read).toBe(false);
  });
});

describe('agent scope', () => {
  it('can read conversations assigned to it and is blocked from others (403)', async () => {
    const assigned = await request(app)
      .get(`/api/conversations/${conversationA}/messages`)
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(assigned.status).toBe(200);

    const unassigned = await request(app)
      .get(`/api/conversations/${conversationB}/messages`)
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(unassigned.status).toBe(403);
  });

  it('lists only tickets assigned to it', async () => {
    const response = await request(app)
      .get('/api/tickets/agent')
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(response.status).toBe(200);
    const ids = (response.body.tickets as Array<{ id: string }>).map((ticket) => ticket.id);
    expect(ids).toContain(ticketA);
    expect(ids).not.toContain(ticketB);
  });

  it('can access its scoped agent queue but not admin analytics', async () => {
    const queue = await request(app)
      .get('/api/analytics/agent-queue')
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(queue.status).toBe(200);

    const overview = await request(app)
      .get('/api/analytics/overview')
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(overview.status).toBe(403);
  });

  it('cannot access admin routes', async () => {
    const response = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${agent1.token}`);
    expect(response.status).toBe(403);
  });
});

describe('admin scope', () => {
  it('can read any conversation', async () => {
    const response = await request(app)
      .get(`/api/conversations/${conversationB}/messages`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(response.status).toBe(200);
  });
});

describe('client-supplied role fields are not trusted', () => {
  it('register ignores a supplied ADMIN role', async () => {
    const email = `authz-register-${randomUUID()}@example.com`;
    const response = await request(app)
      .post('/api/auth/register')
      .send({ email, password: 'Password123!', name: 'Register Attempt', role: 'ADMIN' });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('CUSTOMER');
    const userId = response.body.user.id as string;
    createdUserIds.push(userId);

    const me = await request(app)
      .get('/api/users/me')
      .set('Authorization', `Bearer ${response.body.accessToken as string}`);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('CUSTOMER');
  });

  it('profile update ignores a supplied ADMIN role', async () => {
    const response = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ name: 'Renamed Customer', role: 'ADMIN' });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe('CUSTOMER');

    const persisted = await prisma.user.findUniqueOrThrow({ where: { id: customerA.id } });
    expect(persisted.role).toBe('CUSTOMER');
  });

  it('agent-only route still blocks a customer that supplies role=ADMIN', async () => {
    const response = await request(app)
      .patch('/api/tickets/availability')
      .set('Authorization', `Bearer ${customerA.token}`)
      .send({ status: 'AVAILABLE', role: 'ADMIN' });
    expect(response.status).toBe(403);
  });
});
