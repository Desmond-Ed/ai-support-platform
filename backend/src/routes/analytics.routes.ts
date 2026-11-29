import { Router } from 'express';
import { AnalyticsController } from '../controllers/analytics.controller.js';
import { authenticate, requireRole } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.js';
import { analyticsTimeseriesQuerySchema } from '../validators/analytics.validators.js';

export const analyticsRouter = Router();

analyticsRouter.get(
  '/agent-queue',
  authenticate,
  requireRole('AGENT', 'ADMIN'),
  AnalyticsController.agentQueue,
);
analyticsRouter.get(
  '/overview',
  authenticate,
  requireRole('ADMIN'),
  AnalyticsController.overview,
);
analyticsRouter.get(
  '/timeseries',
  authenticate,
  requireRole('ADMIN'),
  validateQuery(analyticsTimeseriesQuerySchema),
  AnalyticsController.timeseries,
);