import { beforeEach, describe, expect, it, vi } from 'vitest';

const queueAdd = vi.hoisted(() => vi.fn());
const prisma = vi.hoisted(() => ({
  conversation: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  message: {
    findMany: vi.fn(),
  },
}));
const logger = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () {
    return { add: queueAdd };
  }),
  Worker: vi.fn().mockImplementation(function () {
    return { on: vi.fn() };
  }),
}));
vi.mock('../src/config/db.js', () => ({ prisma }));
vi.mock('../src/utils/logger.js', () => ({ logger }));
vi.mock('../src/config/env.js', () => ({
  env: { AI_SERVICE_URL: 'http://ai-service:8000' },
}));
vi.mock('../src/queues/redisConnection.js', () => ({
  redisConnection: {},
}));

import {
  enqueueConversationClassification,
  processTopicClassificationJob,
  topicClassificationJobId,
} from '../src/queues/topicQueue.js';

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('topicQueue', () => {
  it('builds a BullMQ-compatible deterministic jobId without colons', () => {
    const jobId = topicClassificationJobId('conv-123');
    expect(jobId).toBe('classify-conv-123');
    expect(jobId).not.toContain(':');
  });

  it('enqueues classification with a colon-free deterministic jobId, retry budget, and Redis retention bounds (CR-07)', async () => {
    queueAdd.mockResolvedValue({ id: 'classify-conv-123' });

    await enqueueConversationClassification('conv-123');

    expect(queueAdd).toHaveBeenCalledWith(
      'classify-conversation',
      { conversationId: 'conv-123' },
      {
        jobId: 'classify-conv-123',
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: { age: 86_400, count: 1000 },
        removeOnFail: { age: 604_800, count: 1000 },
      },
    );
  });

  it('writes a validated taxonomy topic once when conversation topic is null', async () => {
    prisma.conversation.findUnique.mockResolvedValue({ topic: null });
    prisma.message.findMany.mockResolvedValue([{ content: 'Where is my refund?' }]);
    prisma.conversation.updateMany.mockResolvedValue({ count: 1 });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ topic: 'REFUNDS', confidence: 0.92 }),
      }),
    );

    await processTopicClassificationJob('conv-123');

    expect(prisma.conversation.updateMany).toHaveBeenCalledWith({
      where: { id: 'conv-123', topic: null },
      data: { topic: 'REFUNDS' },
    });
  });

  it('skips AI call when conversation is missing or already classified', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    prisma.conversation.findUnique.mockResolvedValueOnce({ topic: 'SHIPPING' });
    await processTopicClassificationJob('conv-1');

    prisma.conversation.findUnique.mockResolvedValueOnce(null);
    await processTopicClassificationJob('conv-2');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled();
  });

  it('skips AI call when no customer messages exist', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    prisma.conversation.findUnique.mockResolvedValue({ topic: null });
    prisma.message.findMany.mockResolvedValue([]);

    await processTopicClassificationJob('conv-3');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled();
  });

  it('throws on invalid taxonomy or non-2xx AI response so BullMQ retries', async () => {
    prisma.conversation.findUnique.mockResolvedValue({ topic: null });
    prisma.message.findMany.mockResolvedValue([{ content: 'Help me' }]);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockResolvedValue({ topic: 'INVENTED_TOPIC' }),
      }),
    );
    await expect(processTopicClassificationJob('conv-4')).rejects.toThrow(
      'Topic classifier returned an invalid taxonomy value',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 503,
      }),
    );
    await expect(processTopicClassificationJob('conv-4')).rejects.toThrow(
      'Topic classification failed (503)',
    );
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled();
  });

  it('throws when conversationId is empty', async () => {
    await expect(processTopicClassificationJob('')).rejects.toThrow('Missing conversationId');
  });
});
