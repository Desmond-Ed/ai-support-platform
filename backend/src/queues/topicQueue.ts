import { Queue, Worker } from 'bullmq';
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { redisConnection } from './redisConnection.js';
import { logger } from '../utils/logger.js';

const TOPICS = new Set(['ACCOUNTS', 'REFUNDS', 'SECURITY', 'SHIPPING', 'OTHER']);

export const topicClassificationQueue = new Queue('conversation-topic-classification', {
  connection: redisConnection,
});

export const topicClassificationJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 30_000 },
  removeOnComplete: { age: 86_400, count: 1000 },
  removeOnFail: { age: 604_800, count: 1000 },
};

export function topicClassificationJobId(conversationId: string): string {
  return `classify-${conversationId}`;
}

export async function enqueueConversationClassification(conversationId: string): Promise<void> {
  await topicClassificationQueue.add(
    'classify-conversation',
    { conversationId },
    {
      jobId: topicClassificationJobId(conversationId),
      ...topicClassificationJobOptions,
    },
  );
}

export async function processTopicClassificationJob(conversationId: string): Promise<void> {
  if (!conversationId) throw new Error('Missing conversationId');

  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { topic: true },
  });
  if (!conversation || conversation.topic !== null) return;

  const messages = await prisma.message.findMany({
    where: { conversationId, senderType: 'CUSTOMER' },
    select: { content: true },
    orderBy: { createdAt: 'asc' },
  });
  if (messages.length === 0) return;

  const response = await fetch(`${env.AI_SERVICE_URL}/api/classify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: messages.map((message) => message.content) }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Topic classification failed (${response.status})`);

  const payload = (await response.json()) as { topic?: unknown };
  if (typeof payload.topic !== 'string' || !TOPICS.has(payload.topic)) {
    throw new Error('Topic classifier returned an invalid taxonomy value');
  }

  await prisma.conversation.updateMany({
    where: { id: conversationId, topic: null },
    data: { topic: payload.topic as never },
  });
}

export function startTopicClassificationWorker(): void {
  new Worker(
    'conversation-topic-classification',
    async (job) => {
      const conversationId = String(job.data?.conversationId ?? '');
      await processTopicClassificationJob(conversationId);
    },
    { connection: redisConnection },
  ).on('failed', (job, error) => {
    logger.error('Conversation topic classification exhausted or failed', {
      jobId: job?.id,
      error: error.message,
    });
  });
}
