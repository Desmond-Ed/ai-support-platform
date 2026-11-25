import { prisma } from '../config/db.js';

type ConversationRow = { date: string; count: number; ai_resolved: number };
type CountRow = { date: string; count: number };
type ResolutionRow = { date: string; count: number; average_seconds: number | null };
type RatingRow = { rating: number; count: number };

export const AnalyticsRepository = {
  async conversationsCreatedByDay(from: Date, toExclusive: Date): Promise<ConversationRow[]> {
    return prisma.$queryRaw<ConversationRow[]>`
      SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count,
             COUNT(*) FILTER (WHERE "resolvedByAI")::int AS ai_resolved
      FROM "conversations"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${toExclusive}
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  },

  async ticketsCreatedByDay(from: Date, toExclusive: Date): Promise<CountRow[]> {
    return prisma.$queryRaw<CountRow[]>`
      SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count
      FROM "tickets"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${toExclusive}
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  },

  async ticketsResolvedByDay(from: Date, toExclusive: Date): Promise<ResolutionRow[]> {
    return prisma.$queryRaw<ResolutionRow[]>`
      SELECT to_char(date_trunc('day', "resolvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count,
             AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")))::double precision AS average_seconds
      FROM "tickets"
      WHERE "resolvedAt" >= ${from} AND "resolvedAt" < ${toExclusive}
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  },

  async ratingDistribution(from: Date, toExclusive: Date): Promise<RatingRow[]> {
    return prisma.$queryRaw<RatingRow[]>`
      SELECT "rating"::int AS rating, COUNT(*)::int AS count
      FROM "conversation_feedback"
      WHERE "createdAt" >= ${from} AND "createdAt" < ${toExclusive}
      GROUP BY 1
      ORDER BY 1 ASC
    `;
  },

  async customerMessagesInRange(
    from: Date,
    toExclusive: Date,
  ): Promise<Array<{ content: string }>> {
    return prisma.message.findMany({
      where: {
        senderType: 'CUSTOMER',
        createdAt: { gte: from, lt: toExclusive },
      },
      select: { content: true },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
  },
};
