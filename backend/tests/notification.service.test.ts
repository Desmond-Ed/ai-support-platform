import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = vi.hoisted(() => ({
  findForUser: vi.fn(),
  create: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
}));

vi.mock('../src/repositories/NotificationRepository.js', () => ({
  NotificationRepository: repository,
}));

import { NotificationService } from '../src/services/notification.service.js';

beforeEach(() => {
  vi.resetAllMocks();
  repository.findForUser.mockResolvedValue([]);
  repository.markRead.mockResolvedValue(null);
  repository.markAllRead.mockResolvedValue(0);
});

describe('NotificationService', () => {
  it('persists before delivering a socket notification', async () => {
    const stored = {
      id: 'notification-1',
      userId: 'user-1',
      type: 'TICKET_CREATED',
      payload: { type: 'TICKET_CREATED', message: 'Ticket created', resourceId: 'ticket-1' },
      read: false,
    };
    repository.create.mockResolvedValue(stored);
    const emitter = vi.fn();
    NotificationService.setEmitter(emitter);

    const result = await NotificationService.create(
      'user-1',
      'TICKET_CREATED',
      stored.payload,
    );

    expect(repository.create).toHaveBeenCalledWith('user-1', 'TICKET_CREATED', stored.payload);
    expect(emitter).toHaveBeenCalledWith('user-1', stored.payload);
    expect(result).toBe(stored);
  });

  it('preserves a database notification when socket delivery throws', async () => {
    const stored = {
      id: 'notification-2',
      userId: 'user-1',
      type: 'TICKET_RESOLVED',
      payload: { type: 'TICKET_RESOLVED', message: 'Resolved', resourceId: 'ticket-1' },
      read: false,
    };
    repository.create.mockResolvedValue(stored);
    NotificationService.setEmitter(() => {
      throw new Error('socket unavailable');
    });

    await expect(
      NotificationService.create('user-1', 'TICKET_RESOLVED', stored.payload),
    ).resolves.toBe(stored);
    expect(repository.create).toHaveBeenCalledWith(
      'user-1',
      'TICKET_RESOLVED',
      stored.payload,
    );
  });

  it('lists unread notifications and marks read state for only that user', async () => {
    repository.findForUser.mockResolvedValue([{ id: 'notification-1', read: false }]);
    repository.markRead.mockResolvedValue({ id: 'notification-1', read: true });

    await expect(NotificationService.listForUser('user-1', true)).resolves.toEqual([
      { id: 'notification-1', read: false },
    ]);
    await expect(NotificationService.markRead('user-1', 'notification-1')).resolves.toEqual({
      id: 'notification-1',
      read: true,
    });

    expect(repository.findForUser).toHaveBeenCalledWith('user-1', true);
    expect(repository.markRead).toHaveBeenCalledWith('user-1', 'notification-1');
  });

  it('marks all unread notifications for a user as read', async () => {
    repository.markAllRead.mockResolvedValue(2);

    await expect(NotificationService.markAllRead('user-1')).resolves.toBe(2);
    expect(repository.markAllRead).toHaveBeenCalledWith('user-1');
  });
});
