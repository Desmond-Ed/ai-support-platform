import { prisma } from '../config/db.js';
import { AnalyticsRepository } from '../repositories/AnalyticsRepository.js';
import { addUtcDays, eachUtcDate, formatUtcDate, resolveDateRange } from '../utils/dateRange.js';

export interface AnalyticsQuery {
  from?: string;
  to?: string;
}

export interface AnalyticsDay {
  date: string;
  conversationsCreated: number;
  ticketsCreated: number;
  ticketsResolved: number;
  averageResolutionSeconds: number | null;
  aiResolutions: number;
  aiResolutionRate: number;
}

export interface AnalyticsWeek {
  weekStart: string;
  conversationsCreated: number;
  ticketsCreated: number;
  ticketsResolved: number;
  averageResolutionSeconds: number | null;
  aiResolutions: number;
  aiResolutionRate: number;
}

export interface TopicCount {
  topic: string;
  count: number;
}

export interface SatisfactionSummary {
  averageRating: number | null;
  totalFeedback: number;
  distribution: Array<{ rating: number; count: number }>;
}

const TOPIC_STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'also', 'another', 'anything', 'around', 'because',
  "aren't", "can't", "couldn't", "didn't", "doesn't", "don't", "hadn't", "hasn't", "haven't",
  "isn't", "shouldn't", "wasn't", "weren't", "won't", "wouldn't", "i'll", "i'm", "i've", "it's",
  "let's", "that's", "there's", "they're", "they've", "we're", "we've", "what's", "you're",
  "you've", 'getting', 'going', 'looking', 'okay', 'trying', 'yeah',
  'been', 'before', 'being', 'between', 'both', 'cannot', 'could', 'does', 'doing', 'done',
  'down', 'during', 'each', 'even', 'ever', 'from', 'further', 'have', 'having', 'hello',
  'help', 'here', 'hers', 'herself', 'himself', 'into', 'itself', 'just', 'know', 'like',
  'make', 'many', 'might', 'more', 'most', 'much', 'must', 'myself', 'need', 'never',
  'only', 'other', 'ours', 'ourselves', 'over', 'please', 'really', 'same', 'should',
  'since', 'some', 'still', 'such', 'than', 'thank', 'thanks', 'that', 'their', 'theirs',
  'them', 'themselves', 'then', 'there', 'these', 'they', 'thing', 'things', 'this',
  'those', 'through', 'under', 'until', 'very', 'want', 'were', 'what', 'when', 'where',
  'which', 'while', 'will', 'with', 'would', 'your', 'yours', 'yourself', 'yourselves',
]);

function roundSeconds(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  return Math.round(Number(value) * 100) / 100;
}

function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

function percent(part: number, total: number): number {
  return total === 0 ? 0 : roundPercent((part / total) * 100);
}

function weekStart(date: string): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  const daysSinceMonday = (parsed.getUTCDay() + 6) % 7;
  return formatUtcDate(addUtcDays(parsed, -daysSinceMonday));
}

function buildWeekly(series: AnalyticsDay[]): AnalyticsWeek[] {
  const buckets = new Map<
    string,
    {
      weekStart: string;
      conversationsCreated: number;
      ticketsCreated: number;
      ticketsResolved: number;
      aiResolutions: number;
      resolutionSecondsTotal: number;
    }
  >();

  for (const day of series) {
    const key = weekStart(day.date);
    const bucket = buckets.get(key) ?? {
      weekStart: key,
      conversationsCreated: 0,
      ticketsCreated: 0,
      ticketsResolved: 0,
      aiResolutions: 0,
      resolutionSecondsTotal: 0,
    };
    bucket.conversationsCreated += day.conversationsCreated;
    bucket.ticketsCreated += day.ticketsCreated;
    bucket.ticketsResolved += day.ticketsResolved;
    bucket.aiResolutions += day.aiResolutions;
    if (day.averageResolutionSeconds !== null) {
      bucket.resolutionSecondsTotal += day.averageResolutionSeconds * day.ticketsResolved;
    }
    buckets.set(key, bucket);
  }

  return [...buckets.values()].map((bucket) => ({
    weekStart: bucket.weekStart,
    conversationsCreated: bucket.conversationsCreated,
    ticketsCreated: bucket.ticketsCreated,
    ticketsResolved: bucket.ticketsResolved,
    averageResolutionSeconds:
      bucket.ticketsResolved === 0
        ? null
        : roundSeconds(bucket.resolutionSecondsTotal / bucket.ticketsResolved),
    aiResolutions: bucket.aiResolutions,
    aiResolutionRate: percent(bucket.aiResolutions, bucket.conversationsCreated),
  }));
}

function extractTopics(messages: Array<{ content: string }>, limit = 8): TopicCount[] {
  const counts = new Map<string, number>();

  for (const { content } of messages) {
    const words = content.toLowerCase().match(/[a-z][a-z0-9'-]{3,}/g) ?? [];
    for (const word of words) {
      if (TOPIC_STOPWORDS.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([topic, count]) => ({ topic, count }));
}

function buildSatisfaction(rows: Array<{ rating: number; count: number }>): SatisfactionSummary {
  const counts = new Map(rows.map((row) => [Number(row.rating), Number(row.count)]));
  const distribution = [1, 2, 3, 4, 5].map((rating) => ({
    rating,
    count: counts.get(rating) ?? 0,
  }));
  const totalFeedback = distribution.reduce((total, item) => total + item.count, 0);
  const weightedTotal = distribution.reduce((total, item) => total + item.rating * item.count, 0);

  return {
    averageRating: totalFeedback === 0 ? null : roundSeconds(weightedTotal / totalFeedback),
    totalFeedback,
    distribution,
  };
}

export const AnalyticsService = {
  async overview() {
    const [ticketsByStatus, conversations, resolvedByAI, unreadNotifications, knowledgeByStatus] =
      await Promise.all([
        prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.conversation.count(),
        prisma.conversation.count({ where: { resolvedByAI: true } }),
        prisma.notification.count({ where: { read: false } }),
        prisma.knowledgeDocument.groupBy({ by: ['status'], _count: { _all: true } }),
      ]);

    return {
      ticketsByStatus,
      conversations,
      resolvedByAI,
      aiResolutionRate: conversations === 0 ? 0 : (resolvedByAI / conversations) * 100,
      unreadNotifications,
      knowledgeByStatus,
    };
  },

  async timeseries(query: AnalyticsQuery) {
    const range = resolveDateRange(query.from, query.to, { defaultDays: 30, maxDays: 90 });
    const [conversations, ticketsCreated, ticketsResolved, ratingRows, customerMessages] =
      await Promise.all([
        AnalyticsRepository.conversationsCreatedByDay(range.fromDate, range.toDateExclusive),
        AnalyticsRepository.ticketsCreatedByDay(range.fromDate, range.toDateExclusive),
        AnalyticsRepository.ticketsResolvedByDay(range.fromDate, range.toDateExclusive),
        AnalyticsRepository.ratingDistribution(range.fromDate, range.toDateExclusive),
        AnalyticsRepository.customerMessagesInRange(range.fromDate, range.toDateExclusive),
      ]);

    const conversationCounts = new Map(
      conversations.map((row) => [
        row.date,
        { count: Number(row.count), aiResolved: Number(row.ai_resolved) },
      ]),
    );
    const ticketCounts = new Map(ticketsCreated.map((row) => [row.date, Number(row.count)]));
    const resolutionByDate = new Map(
      ticketsResolved.map((row) => [
        row.date,
        { count: Number(row.count), averageSeconds: roundSeconds(row.average_seconds) },
      ]),
    );

    const series: AnalyticsDay[] = eachUtcDate(range.from, range.dayCount).map((date) => {
      const conversation = conversationCounts.get(date);
      const resolution = resolutionByDate.get(date);
      const conversationsCreated = conversation?.count ?? 0;
      const aiResolutions = conversation?.aiResolved ?? 0;
      return {
        date,
        conversationsCreated,
        ticketsCreated: ticketCounts.get(date) ?? 0,
        ticketsResolved: resolution?.count ?? 0,
        averageResolutionSeconds: resolution?.averageSeconds ?? null,
        aiResolutions,
        aiResolutionRate: percent(aiResolutions, conversationsCreated),
      };
    });

    const totals = series.reduce(
      (current, day) => ({
        conversationsCreated: current.conversationsCreated + day.conversationsCreated,
        ticketsCreated: current.ticketsCreated + day.ticketsCreated,
        ticketsResolved: current.ticketsResolved + day.ticketsResolved,
        aiResolutions: current.aiResolutions + day.aiResolutions,
        resolutionSecondsTotal:
          current.resolutionSecondsTotal +
          (day.averageResolutionSeconds === null
            ? 0
            : day.averageResolutionSeconds * day.ticketsResolved),
      }),
      {
        conversationsCreated: 0,
        ticketsCreated: 0,
        ticketsResolved: 0,
        aiResolutions: 0,
        resolutionSecondsTotal: 0,
      },
    );

    return {
      range: { from: range.from, to: range.to, days: range.dayCount },
      series,
      weekly: buildWeekly(series),
      summary: {
        conversationsCreated: totals.conversationsCreated,
        ticketsCreated: totals.ticketsCreated,
        ticketsResolved: totals.ticketsResolved,
        averageResolutionSeconds:
          totals.ticketsResolved === 0
            ? null
            : roundSeconds(totals.resolutionSecondsTotal / totals.ticketsResolved),
        aiResolutions: totals.aiResolutions,
        aiResolutionRate: percent(totals.aiResolutions, totals.conversationsCreated),
      },
      topics: extractTopics(customerMessages),
      satisfaction: buildSatisfaction(ratingRows),
    };
  },
};
