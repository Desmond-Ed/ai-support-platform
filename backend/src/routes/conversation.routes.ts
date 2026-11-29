import { Router } from 'express';
import { ConversationController } from '../controllers/conversation.controller.js';
import { authenticate, requireRole } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validate.js';
import {
  createAgentMessageSchema,
  createFeedbackSchema,
  createMessageSchema,
  markResolvedSchema,
} from '../validators/conversation.validators.js';

export const conversationRouter = Router();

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
conversationRouter.post('/:id/messages', validateBody(createMessageSchema), ConversationController.addMessage);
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