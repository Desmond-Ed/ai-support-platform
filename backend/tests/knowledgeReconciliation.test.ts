import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJob = vi.hoisted(() => vi.fn());
const transactionClient = vi.hoisted(() => ({}));
const prisma = vi.hoisted(() => ({ $transaction: vi.fn() }));
const auditRecord = vi.hoisted(() => vi.fn());
const knowledgeRepository = vi.hoisted(() => ({
  findStaleUnfinished: vi.fn(),
  markStaleIngestionFailed: vi.fn(),
  markIngestionProcessingIfUnfinished: vi.fn(),
  markIngestionReadyIfUnfinished: vi.fn(),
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
vi.mock('../src/config/db.js', () => ({ prisma }));
vi.mock('../src/services/audit.service.js', () => ({
  AuditService: { record: auditRecord },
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
  knowledgeIngestionJobOptions,
  processKnowledgeIngestionJob,
  reconcileStuckKnowledgeDocuments,
  startKnowledgeReconciliationSweep,
} from '../src/queues/knowledgeQueue.js';

beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((callback) => callback(transactionClient));
  auditRecord.mockResolvedValue({ id: 'audit-1' });
});

describe('reconcileStuckKnowledgeDocuments', () => {
  it('configures bounded Redis retention on knowledge ingestion jobs (CR-07)', () => {
    expect(knowledgeIngestionJobOptions).toMatchObject({
      attempts: 4,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: { age: 86_400, count: 1000 },
      removeOnFail: { age: 604_800, count: 1000 },
    });
  });

  it('reconciles stale PENDING/PROCESSING documents and writes a transactional system audit (CR-08)', async () => {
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
      transactionClient,
    );
    expect(knowledgeRepository.markStaleIngestionFailed).toHaveBeenNthCalledWith(
      2,
      'doc-failed-job',
      2,
      expectedCutoff,
      expect.stringContaining('failed'),
      transactionClient,
    );
    expect(auditRecord).toHaveBeenCalledTimes(2);
    expect(auditRecord).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        actorId: null,
        system: true,
        action: 'KNOWLEDGE_INGESTION_RECONCILED_FAILED',
        entityType: 'KnowledgeDocument',
        entityId: 'doc-missing',
        metadata: expect.objectContaining({
          documentId: 'doc-missing',
          previousStatus: 'PENDING',
          ingestionStatus: 'FAILED',
          ingestionAttempt: 0,
          jobId: 'knowledge-document-doc-missing',
        }),
      }),
      transactionClient,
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
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('does not write an audit row or count reconciled if conditional DB update matches 0 rows', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    knowledgeRepository.findStaleUnfinished.mockResolvedValue([
      { id: 'doc-raced', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:30:00.000Z') },
    ]);
    getJob.mockResolvedValueOnce(null);
    knowledgeRepository.markStaleIngestionFailed.mockResolvedValueOnce({ count: 0 });

    const summary = await reconcileStuckKnowledgeDocuments({ now });

    expect(summary).toEqual({ checked: 1, reconciled: 0, skippedActive: 0, errors: 0 });
    expect(auditRecord).not.toHaveBeenCalled();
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
    expect(auditRecord).toHaveBeenCalledTimes(1);
  });

  it('runs an initial delayed startup sweep plus periodic sweeps and stops cleanly (CR-09)', async () => {
    vi.useFakeTimers();
    try {
      knowledgeRepository.findStaleUnfinished.mockResolvedValue([]);
      const handle = startKnowledgeReconciliationSweep({
        initialDelayMs: 250,
        intervalMs: 1_000,
        maxAgeMs: 60_000,
      });

      await vi.advanceTimersByTimeAsync(300);
      expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1_800);
      expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledTimes(3);

      handle.stop();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(knowledgeRepository.findStaleUnfinished).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pages past active rows so newer stuck documents are reconciled in the same sweep (F-10)', async () => {
    const now = new Date('2026-12-04T12:00:00.000Z');
    knowledgeRepository.findStaleUnfinished
      .mockResolvedValueOnce([
        { id: 'doc-active-1', status: 'PROCESSING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:20:00.000Z') },
        { id: 'doc-active-2', status: 'PROCESSING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:21:00.000Z') },
      ])
      .mockResolvedValueOnce([
        { id: 'doc-stuck-3', status: 'PENDING', ingestionAttempt: 0, updatedAt: new Date('2026-12-04T11:25:00.000Z') },
      ]);
    getJob
      .mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue('active') })
      .mockResolvedValueOnce({ getState: vi.fn().mockResolvedValue('waiting') })
      .mockResolvedValueOnce(null);
    knowledgeRepository.markStaleIngestionFailed.mockResolvedValueOnce({ count: 1 });

    const summary = await reconcileStuckKnowledgeDocuments({ now, limit: 2 });

    expect(summary).toEqual({ checked: 3, reconciled: 1, skippedActive: 2, errors: 0 });
    expect(knowledgeRepository.findStaleUnfinished).toHaveBeenNthCalledWith(
      2,
      new Date('2026-12-04T11:45:00.000Z'),
      2,
      expect.anything(),
      ['doc-active-1', 'doc-active-2'],
    );
    expect(auditRecord).toHaveBeenCalledTimes(1);
  });
});

describe('processKnowledgeIngestionJob (Node-owned status transitions, Gate 7 / F-11)', () => {
  it('marks PROCESSING, calls Python ingest, and marks READY conditionally on success', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'READY', documentId: 'doc-1', chunkCount: 3 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    try {
      const result = await processKnowledgeIngestionJob({
        data: { documentId: 'doc-1' },
        attemptsMade: 0,
        opts: { attempts: 4 },
      });

      expect(result).toEqual({ status: 'READY', documentId: 'doc-1', chunkCount: 3 });
      expect(knowledgeRepository.markIngestionProcessingIfUnfinished).toHaveBeenCalledWith('doc-1');
      expect(knowledgeRepository.markIngestionReadyIfUnfinished).toHaveBeenCalledWith('doc-1');
      expect(knowledgeRepository.markIngestionFailedIfUnfinished).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('leaves document unfinished on intermediate retry failure', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('provider rate limited', { status: 503 }),
    );

    try {
      await expect(
        processKnowledgeIngestionJob({
          data: { documentId: 'doc-2' },
          attemptsMade: 0,
          opts: { attempts: 4 },
        }),
      ).rejects.toThrow(/AI ingestion failed \(503\)/);

      expect(knowledgeRepository.markIngestionProcessingIfUnfinished).toHaveBeenCalledWith('doc-2');
      expect(knowledgeRepository.markIngestionReadyIfUnfinished).not.toHaveBeenCalled();
      expect(knowledgeRepository.markIngestionFailedIfUnfinished).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('marks FAILED conditionally when final retry is exhausted', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('embedding failure', { status: 500 }),
    );

    try {
      await expect(
        processKnowledgeIngestionJob({
          data: { documentId: 'doc-3' },
          attemptsMade: 3,
          opts: { attempts: 4 },
        }),
      ).rejects.toThrow(/AI ingestion failed \(500\)/);

      expect(knowledgeRepository.markIngestionReadyIfUnfinished).not.toHaveBeenCalled();
      expect(knowledgeRepository.markIngestionFailedIfUnfinished).toHaveBeenCalledWith(
        'doc-3',
        expect.stringContaining('AI ingestion failed (500)'),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
