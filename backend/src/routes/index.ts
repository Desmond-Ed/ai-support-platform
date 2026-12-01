import { Router, type Router as ExpressRouter } from 'express';
import { authRouter } from './auth.routes.js';
import { adminRouter } from './admin.routes.js';
import { analyticsRouter } from './analytics.routes.js';
import { conversationRouter } from './conversation.routes.js';
import { healthRouter } from './health.routes.js';
import { knowledgeRouter } from './knowledge.routes.js';
import { notificationRouter } from './notification.routes.js';
import { ticketRouter } from './ticket.routes.js';
import { userRouter } from './user.routes.js';

export const routeMounts: Array<{ path: string; router: ExpressRouter }> = [
  { path: '/health', router: healthRouter },
  { path: '/auth', router: authRouter },
  { path: '/admin', router: adminRouter },
  { path: '/analytics', router: analyticsRouter },
  { path: '/users', router: userRouter },
  { path: '/conversations', router: conversationRouter },
  { path: '/knowledge', router: knowledgeRouter },
  { path: '/notifications', router: notificationRouter },
  { path: '/tickets', router: ticketRouter },
];

export const router = Router();

for (const mount of routeMounts) {
  router.use(mount.path, mount.router);
}
