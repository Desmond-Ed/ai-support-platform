import { Queue, Worker } from 'bullmq';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { KnowledgeDocumentRepository } from '../repositories/KnowledgeDocumentRepository.js';
import { AuditService } from '../services/audit.service.js';
import { logger } from '../utils/logger.js';
import { redisConnection } from './redisConnection.js';

export const knowledgeIngestionJobOptions = {
  attempts: env.KNOWLEDGE_INGESTION_ATTEMPTS,
  backoff: { type: 'exponential' as const, delay: 30_000 },
  removeOnComplete: { age: 86_400, count: 1000 },
  removeOnFail: { age: 604_800, count: 1000 },
};

export const knowledgeIngestionQueue = new Queue('knowledge-ingestion', {
  connection: redisConnection,
});

export function knowledgeIngestionJobId(documentId: string, attempt: number): string {
  return attempt <= 0
    ? `knowledge-document-${documentId}`
    : `knowledge-document-${documentId}-retry-${attempt}`;
}

const ACTIVE_JOB_STATES = new Set([
  'active',
  'waiting',
  'delayed',
  'prioritized',
  'waiting-children',
]);

const DEFAULT_RECONCILE_MAX_AGE_MS = 15 * 60 * 1000;
const DEFAULT_RECONCILE_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_RECONCILE_INITIAL_DELAY_MS = 30 * 1000;
const DEFAULT_RECONCILE_LIMIT = 50;

export interface KnowledgeReconciliationSummary {
  checked: number;
  reconciled: number;
  skippedActive: number;
  errors: number;
}

export async function getKnowledgeIngestionJobState(jobId: string): Promise<string | null> {
  const job = await knowledgeIngestionQueue.getJob(jobId);
  if (!job) return null;
  return job.getState();
}

export async function reconcileStuckKnowledgeDocuments(options?: {
  maxAgeMs?: number;
  now?: Date;
  limit?: number;
}): Promise<KnowledgeReconciliationSummary> {
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_RECONCILE_MAX_AGE_MS;
  const now = options?.now ?? new Date();
  const limit = options?.limit ?? DEFAULT_RECONCILE_LIMIT;
  const cutoff = new Date(now.getTime() - maxAgeMs);

  const summary: KnowledgeReconciliationSummary = {
    checked: 0,
    reconciled: 0,
    skippedActive: 0,
    errors: 0,
  };
  const seenIds: string[] = [];
  const maxPages = 10;

  for (let page = 0; page < maxPages; page += 1) {
    const candidates =
      seenIds.length > 0
        ? await KnowledgeDocumentRepository.findStaleUnfinished(cutoff, limit, prisma, [...seenIds])
        : await KnowledgeDocumentRepository.findStaleUnfinished(cutoff, limit);

    if (candidates.length === 0) break;
    summary.checked += candidates.length;

    for (const doc of candidates) {
      seenIds.push(doc.id);
      try {
        const jobId = knowledgeIngestionJobId(doc.id, doc.ingestionAttempt);
        const jobState = await getKnowledgeIngestionJobState(jobId);

        if (jobState && ACTIVE_JOB_STATES.has(jobState)) {
          summary.skippedActive += 1;
          continue;
        }

        const reason =
          jobState === null
            ? 'Ingestion job was lost before completion; marked failed by reconciliation sweep'
            : `Ingestion job ended in state "${jobState}" while document remained ${doc.status}; marked failed by reconciliation sweep`;

        const updated = await prisma.$transaction(async (tx) => {
          const result = await KnowledgeDocumentRepository.markStaleIngestionFailed(
            doc.id,
            doc.ingestionAttempt,
            cutoff,
            reason,
            tx,
          );
          if (result.count > 0) {
            await AuditService.record(
              {
                actorId: null,
                system: true,
                action: 'KNOWLEDGE_INGESTION_RECONCILED_FAILED',
                entityType: 'KnowledgeDocument',
                entityId: doc.id,
                metadata: {
                  documentId: doc.id,
                  previousStatus: doc.status,
                  ingestionStatus: 'FAILED',
                  ingestionAttempt: doc.ingestionAttempt,
                  jobId,
                  reason,
                },
              },
              tx,
            );
          }
          return result;
        });

        if (updated.count > 0) {
          summary.reconciled += 1;
          logger.warn('Reconciled stuck knowledge ingestion document to FAILED', {
            documentId: doc.id,
            ingestionAttempt: doc.ingestionAttempt,
            previousStatus: doc.status,
            jobState,
          });
        }
      } catch (error) {
        summary.errors += 1;
        logger.error('Failed to reconcile stale knowledge document', {
          documentId: doc.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (candidates.length < limit) break;
  }

  return summary;
}

export function startKnowledgeReconciliationSweep(options?: {
  intervalMs?: number;
  maxAgeMs?: number;
  initialDelayMs?: number;
}): { stop: () => void } {
  const intervalMs = options?.intervalMs ?? DEFAULT_RECONCILE_INTERVAL_MS;
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_RECONCILE_MAX_AGE_MS;
  const initialDelayMs = options?.initialDelayMs ?? DEFAULT_RECONCILE_INITIAL_DELAY_MS;
  let inFlight = false;

  const runSweep = () => {
    if (inFlight) return;
    inFlight = true;
    void reconcileStuckKnowledgeDocuments({ maxAgeMs })
      .catch((error) => {
        logger.error('Knowledge reconciliation sweep failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        inFlight = false;
      });
  };

  const initialTimer = setTimeout(runSweep, initialDelayMs);
  initialTimer.unref();

  const timer = setInterval(runSweep, intervalMs);
  timer.unref();

  return {
    stop: () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    },
  };
}

export async function processKnowledgeIngestionJob(job: {
  data?: { documentId?: unknown };
  attemptsMade: number;
  opts: { attempts?: number };
}): Promise<unknown> {
  const documentId = String(job.data?.documentId ?? '');
  if (!documentId) {
    throw new Error('Missing documentId for knowledge ingestion');
  }

  const attempt = job.attemptsMade + 1;
  const maxAttempts = job.opts.attempts ?? 1;

  try {
    await KnowledgeDocumentRepository.markIngestionProcessingIfUnfinished(documentId);

    const response = await fetch(`${env.AI_SERVICE_URL}/api/knowledge/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ documentId, attempt, maxAttempts }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`AI ingestion failed (${response.status}): ${text}`);
    }

    const result = await response.json();
    await KnowledgeDocumentRepository.markIngestionReadyIfUnfinished(documentId);
    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (attempt >= maxAttempts) {
      try {
        await KnowledgeDocumentRepository.markIngestionFailedIfUnfinished(documentId, errorMessage);
      } catch (updateError) {
        logger.error('Failed to reconcile knowledge ingestion status', {
          documentId,
          error: updateError instanceof Error ? updateError.message : String(updateError),
        });
      }
      logger.error('Knowledge ingestion exhausted retries', {
        documentId,
        attempt,
        maxAttempts,
        error: errorMessage,
      });
    }
    throw error;
  }
}

export function startKnowledgeIngestionWorker(): void {
  new Worker('knowledge-ingestion', processKnowledgeIngestionJob, {
    connection: redisConnection,
  });
}
