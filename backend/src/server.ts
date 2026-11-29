import { createServer } from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { startKnowledgeIngestionWorker } from './queues/knowledgeQueue.js';
import { startTopicClassificationWorker } from './queues/topicQueue.js';
import { logger } from './utils/logger.js';
import { initSocketServer } from './sockets/index.js';
import { emitConversationMessage, emitNotification, emitTicketUpdated } from './sockets/index.js';
import { NotificationService } from './services/notification.service.js';
import { ConversationService } from './services/conversation.service.js';

const app = createApp();
const httpServer = createServer(app);

// Socket.IO is attached to the same HTTP server (not a separate port) so
// Render only needs to expose one port for the backend service.
const io = initSocketServer(httpServer);
NotificationService.setEmitter((userId, payload) => {
  emitNotification(io, [userId], payload);

  if (payload.type === 'TICKET_RESOLVED' && payload.resourceId) {
    emitTicketUpdated(io, [userId], {
      ticketId: payload.resourceId,
      status: 'RESOLVED',
    });
  }
});
ConversationService.setEmitter((conversationId, payload) => {
  emitConversationMessage(io, conversationId, payload);
});
startKnowledgeIngestionWorker();
startTopicClassificationWorker();

httpServer.listen(env.PORT, () => {
  logger.info(`Backend listening on port ${env.PORT}`, { env: env.NODE_ENV });
});

function shutdown(signal: string): void {
  logger.info(`Received ${signal}, shutting down gracefully`);
  httpServer.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
