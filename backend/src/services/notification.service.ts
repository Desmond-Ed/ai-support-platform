import type { Notification, NotificationType } from '../generated/prisma/client.js';
import { NotificationRepository } from '../repositories/NotificationRepository.js';
import type { RealtimeEvents } from '../sockets/index.js';
import { logger } from '../utils/logger.js';

type NotificationPayload = RealtimeEvents['notification'];
type NotificationEmitter = (userId: string, payload: NotificationPayload) => void;

let emitNotification: NotificationEmitter | undefined;

export const NotificationService = {
  setEmitter(emitter: NotificationEmitter): void {
    emitNotification = emitter;
  },

  async listForUser(userId: string, unreadOnly = false): Promise<Notification[]> {
    return NotificationRepository.findForUser(userId, unreadOnly);
  },

  async markRead(userId: string, notificationId: string): Promise<Notification | null> {
    return NotificationRepository.markRead(userId, notificationId);
  },

  async markAllRead(userId: string): Promise<number> {
    return NotificationRepository.markAllRead(userId);
  },

  async create(
    userId: string,
    type: NotificationType,
    payload: NotificationPayload,
  ): Promise<Notification> {
    const notification = await NotificationRepository.create(userId, type, payload);
    try {
      emitNotification?.(userId, payload);
    } catch (error) {
      logger.warn('Notification socket delivery failed; database notification preserved', {
        notificationId: notification.id,
        userId,
        error: String(error),
      });
    }
    return notification;
  },
};