import type { Request, Response } from 'express';
import { AnalyticsService } from '../services/analytics.service.js';
import type { AnalyticsTimeseriesQuery } from '../validators/analytics.validators.js';

export const AnalyticsController = {
  async agentQueue(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      res.status(401).json({ error: { message: 'Not authenticated' } });
      return;
    }
    res.status(200).json(await AnalyticsService.agentQueue(req.user.id));
  },

  async overview(_req: Request, res: Response): Promise<void> {
    res.status(200).json({ overview: await AnalyticsService.overview() });
  },

  async timeseries(req: Request, res: Response): Promise<void> {
    const query = req.query as AnalyticsTimeseriesQuery;
    res.status(200).json(await AnalyticsService.timeseries({ from: query.from, to: query.to }));
  },
};
