import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJob = vi.hoisted(() => vi.fn());
const knowledgeRepository = vi.hoisted(() => ({
  findStaleUnfinished: vi.fn(),
  markStaleIngestionFailed: vi.fn(),
  markIngestionFailedIfUnfinished: vi.fn(),
}));
const logger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () {
    return { getJob };
  }),
  Worker: vi.fn().mockImplementation(function () {
    return {};
  }),
}));
vi.mock('../src/repositories/KnowledgeDocumentRepository.js', () => ({
  KnowledgeDocumentRepository: knowledgeRepository,
}));
vi.mock('../src/utils/logger.js', () => ({ logger }));
vi.mock('../src/config/env.js', () => ({
  env: {
    AI_SERVICE_URL: 'http://ai-service:8000',
    KNOWLEDGE_INGESTION_ATTEMPTS: 4,
  },
}));
vi.mock('../src/queues/redisConnection.js', () => ({
  redisConnection: {},
}));

import {
  reconcileStuckKnowledgeDocuments,
  startKnowledgeReconciliationSweep,
} from '../src/queues/knowledgeQueue.js';

beforeEach(() => {
  vi.resetAllMocks();
});

describe('reconcileStuckKnowledgeDocuments', () => {
  it('reconciles stale PENDING/PROCESSING documents when the BullMQ job is missing or terminal', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    const maxAgeMs = 15 * 60 * 1000;
    const expectedCutoff = new Date(now.getTime() - maxAgeMs);

    knowledgeRepository.findStaleUnfinished.mockResolvedValue([
      { id: 'doc-missing', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:30:00.000Z') },
      { id: 'doc-failed-job', status: 'PROCESSING', ingestionAttempt: 2, updatedAt: new Date('2026-12-04T11:35:00.000Z') },
    ]);
    getJob
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue('failed') });
    knowledgeRepository.markStaleIngestionFailed.mockResolvedValue({ count: 1 });

    const summary = await reconcileStuckKnowledgeDocuments({ now, maxAgeMs });

    expect(summary).toEqual({ checked: 2, reconciled: 2, skippedActive: 0, errors: 0 });
    expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledWith(expectedCutoff, 50);
    expect(getJob).toHaveBeenNthCalledWith(1, 'knowledge-document-doc-missing');
    expect(getJob).toHaveBeenNthCalledWith(2, 'knowledge-document-doc-failed-job-retry-2');
    expect(knowledgeRepository.markStaleIngestionFailed).toHaveBeenNthCalledWith(
      1,
      'doc-missing',
      0,
      expectedCutoff,
      expect.stringContaining('lost'),
    );
    expect(knowledgeRepository.markStaleIngestionFailed).toHaveBeenNthCalledWith(
      2,
      'doc-failed-job',
      2,
      expectedCutoff,
      expect.stringContaining('failed'),
    );
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('skips documents whose BullMQ job is still active, waiting, or delayed', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    knowledgeRepository.findStaleUnfinished.mockResolvedValue([
      { id: 'doc-active', status: 'PROCESSING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:40:00.000Z') },
      { id: 'doc-delayed', status: 'PENDING', ingestionAttempt: 1, updatedAt: new Date('2026-12-04T11:41:00.000Z') },
    ]);
    getJob
      .mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue('active') })
      .mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue('delayed') });

    const summary = await reconcileStuckKnowledgeDocuments({ now });

    expect(summary).toEqual({ checked: 2, reconciled: 0, skippedActive: 2, errors: 0 });
    expect(knowledgeRepository.markStaleIngestionFailed).not.toHaveBeenCalled();
  });

  it('does not count a document as reconciled if conditional DB update matches 0 rows', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    knowledgeRepository.findStaleUnfinished.mockResolvedValue([
      { id: 'doc-raced', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:30:00.000Z') },
    ]);
    getJob.mockResolvedValueOnce(null);
    knowledgeRepository.markStaleIngestionFailed.mockResolvedValueOnce({ count: 0 });

    const summary = await reconcileStuckKnowledgeDocuments({ now });

    expect(summary).toEqual({ checked: 1, reconciled: 0, skippedActive: 0, errors: 0 });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('isolates per-document errors and continues reconciling remaining rows', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    knowledgeRepository.findStaleUnfinished.mockResolvedValue([
      { id: 'doc-err', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:30:00.000Z') },
      { id: 'doc-ok', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:31:00.000Z') },
    ]);
    getJob
      .mockRejectedValueOnce(new Error('Redis timeout'))
      .mockResolvedValueOnce(null);
    knowledgeRepository.markStaleIngestionFailed.mockResolvedValueOnce({ count: 1 });

    const summary = await reconcileStuckKnowledgeDocuments({ now });

    expect(summary).toEqual({ checked: 2, reconciled: 1, skippedActive: 0, errors: 1 });
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('schedules a periodic unref-ed sweep and stops cleanly', async () => {
    vi.useFakeTimers();
    try {
      knowledgeRepository.findStaleUnfinished.mockResolvedValue([]);
      const handle = startKnowledgeReconciliationSweep({ intervalMs: 1_000, maxAgeMs: 60_000 });

      await vi.advanceTimersByTimeAsync(2_100);
      expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledTimes(2);

      handle.stop();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
