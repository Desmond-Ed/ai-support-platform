import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = vi.hoisted(() => ({
  conversationsCreatedByDay: vi.fn(),
  ticketsCreatedByDay: vi.fn(),
  ticketsResolvedByDay: vi.fn(),
  ratingDistribution: vi.fn(),
  topicDistribution: vi.fn(),
  ticketsByStatus: vi.fn(),
}));

vi.mock('../src/config/db.js', () => ({ prisma: {} }));
vi.mock('../src/repositories/AnalyticsRepository.js', () => ({
  AnalyticsRepository: repository,
}));

import { AnalyticsService } from '../src/services/analytics.service.js';

beforeEach(() => {
  vi.resetAllMocks();
  repository.ticketsCreatedByDay.mockResolvedValue([]);
  repository.ticketsResolvedByDay.mockResolvedValue([]);
  repository.ratingDistribution.mockResolvedValue([]);
  repository.topicDistribution.mockResolvedValue([]);
  repository.ticketsByStatus.mockResolvedValue([]);
});

describe('AnalyticsService.timeseries', () => {
  it('zero-fills the series and adds AI rate, weekly buckets, topics, and satisfaction', async () => {
    repository.conversationsCreatedByDay.mockResolvedValue([
      { date: '2026-01-05', count: 4, ai_resolved: 3 },
      { date: '2026-01-06', count: 2, ai_resolved: 0 },
    ]);
    repository.ticketsCreatedByDay.mockResolvedValue([{ date: '2026-01-05', count: 1 }]);
    repository.ticketsResolvedByDay.mockResolvedValue([
      { date: '2026-01-05', count: 1, average_seconds: 120 },
    ]);
    repository.ratingDistribution.mockResolvedValue([
      { rating: 4, count: 1 },
      { rating: 5, count: 3 },
    ]);
    repository.topicDistribution.mockResolvedValue([
      { topic: 'REFUNDS', count: 3 },
      { topic: null, count: 1 },
    ]);

    const result = await AnalyticsService.timeseries({ from: '2026-01-05', to: '2026-01-06' });

    expect(result.series).toHaveLength(2);
    expect(result.series[0]).toMatchObject({
      date: '2026-01-05',
      conversationsCreated: 4,
      aiResolutions: 3,
      aiResolutionRate: 75,
      ticketsCreated: 1,
      ticketsResolved: 1,
      averageResolutionSeconds: 120,
    });
    expect(result.series[1]).toMatchObject({
      date: '2026-01-06',
      conversationsCreated: 2,
      aiResolutions: 0,
      aiResolutionRate: 0,
      ticketsCreated: 0,
      ticketsResolved: 0,
      averageResolutionSeconds: null,
    });
    expect(result.summary).toMatchObject({
      conversationsCreated: 6,
      aiResolutions: 3,
      aiResolutionRate: 50,
      ticketsCreated: 1,
      ticketsResolved: 1,
      averageResolutionSeconds: 120,
    });
    expect(result.weekly).toEqual([
      {
        weekStart: '2026-01-05',
        conversationsCreated: 6,
        ticketsCreated: 1,
        ticketsResolved: 1,
        averageResolutionSeconds: 120,
        aiResolutions: 3,
        aiResolutionRate: 50,
      },
    ]);
    expect(result.topics).toEqual([
      { topic: 'REFUNDS', count: 3 },
      { topic: 'UNCLASSIFIED', count: 1 },
    ]);
    expect(result.satisfaction).toEqual({
      averageRating: 4.75,
      totalFeedback: 4,
      distribution: [
        { rating: 1, count: 0 },
        { rating: 2, count: 0 },
        { rating: 3, count: 0 },
        { rating: 4, count: 1 },
        { rating: 5, count: 3 },
      ],
    });
  });

  it('handles an empty range without feedback or messages', async () => {
    repository.conversationsCreatedByDay.mockResolvedValue([]);

    const result = await AnalyticsService.timeseries({ from: '2026-02-01', to: '2026-02-01' });

    expect(result.series).toEqual([
      {
        date: '2026-02-01',
        conversationsCreated: 0,
        ticketsCreated: 0,
        ticketsResolved: 0,
        averageResolutionSeconds: null,
        aiResolutions: 0,
        aiResolutionRate: 0,
      },
    ]);
    expect(result.summary.averageResolutionSeconds).toBeNull();
    expect(result.satisfaction.averageRating).toBeNull();
    expect(result.satisfaction.totalFeedback).toBe(0);
    expect(result.topics).toEqual([]);
  });
});
