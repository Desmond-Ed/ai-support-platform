import { Router } from 'express';
import { env } from '../config/env.js';
import { ConversationController } from '../controllers/conversation.controller.js';
import { authenticate, requireRole } from '../middleware/auth.middleware.js';
import { createRateLimiter, normalizeClientIp } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import {
  createAgentMessageSchema,
  createFeedbackSchema,
  createMessageSchema,
  markResolvedSchema,
} from '../validators/conversation.validators.js';

export const conversationRouter = Router();

const chatMessageRateLimiter = createRateLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_CHAT_MAX,
  keyPrefix: 'chat-msg',
  keyGenerator: (req) => req.user?.id ?? normalizeClientIp(req.ip || req.socket.remoteAddress),
  skip: () => env.NODE_ENV === 'test',
});

conversationRouter.use(authenticate);
conversationRouter.get('/', ConversationController.list);
conversationRouter.get('/:id/messages', ConversationController.listMessages);
conversationRouter.post('/', ConversationController.create);
conversationRouter.post('/:id/handoff', ConversationController.handoff);
conversationRouter.post(
  '/:id/resolve',
  requireRole('CUSTOMER'),
  validateBody(markResolvedSchema),
  ConversationController.markResolved,
);
conversationRouter.post(
  '/:id/messages',
  chatMessageRateLimiter,
  validateBody(createMessageSchema),
  ConversationController.addMessage,
);
conversationRouter.post(
  '/:id/feedback',
  requireRole('CUSTOMER'),
  validateBody(createFeedbackSchema),
  ConversationController.submitFeedback,
);
conversationRouter.post(
  '/:id/agent-messages',
  requireRole('AGENT', 'ADMIN'),
  validateBody(createAgentMessageSchema),
  ConversationController.addAgentMessage,
);