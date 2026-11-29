import { describe, expect, it, vi } from 'vitest';

const verifyAccessToken = vi.hoisted(() => vi.fn());
const findFirst = vi.hoisted(() => vi.fn());

vi.mock('../src/utils/jwt.js', () => ({ verifyAccessToken }));
vi.mock('../src/config/db.js', () => ({
  prisma: {
    conversation: { findFirst },
    ticket: { findFirst },
  },
}));

import {
  authenticateSocket,
  canSubscribeToResource,
  emitConversationMessage,
  emitTicketUpdated,
  emitAgentAssigned,
  socketRooms,
} from '../src/sockets/index.js';

function socket(overrides: Record<string, unknown> = {}) {
  return {
    handshake: {
      auth: {},
      headers: {},
      ...overrides,
    },
    data: {},
  } as never;
}

describe('Socket.IO authentication', () => {
  it('rejects a connection without an access token', () => {
    const next = vi.fn();

    authenticateSocket(socket(), next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Authentication required' }));
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('accepts an access token from the handshake auth payload', () => {
    const next = vi.fn();
    verifyAccessToken.mockReturnValue({ sub: 'user-1', role: 'CUSTOMER' });
    const client = socket({ auth: { token: 'access-token' } }) as { data: { user?: unknown } };

    authenticateSocket(client as never, next);

    expect(verifyAccessToken).toHaveBeenCalledWith('access-token');
    expect(client.data.user).toEqual({ sub: 'user-1', role: 'CUSTOMER' });
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects an invalid or expired access token', () => {
    verifyAccessToken.mockImplementation(() => {
      throw new Error('expired');
    });
    const next = vi.fn();

    authenticateSocket(socket({ auth: { token: 'bad-token' } }), next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Invalid or expired access token' }),
    );
  });

  it('provides stable private room names', () => {
    expect(socketRooms.user('user-1')).toBe('user:user-1');
    expect(socketRooms.conversation('conversation-1')).toBe('conversation:conversation-1');
  });

  it('allows a subscribed customer-owned resource', async () => {
    findFirst.mockResolvedValue({ id: 'conversation-1' });

    await expect(
      canSubscribeToResource(
        { sub: 'user-1', role: 'CUSTOMER' },
        { resource: 'conversation', resourceId: 'conversation-1' },
      ),
    ).resolves.toBe(true);
  });

  it('denies a customer joining another customer conversation room', async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      canSubscribeToResource(
        { sub: 'customer-1', role: 'CUSTOMER' },
        { resource: 'conversation', resourceId: 'conversation-other' },
      ),
    ).resolves.toBe(false);
  });

  it('allows admins to subscribe to any conversation', async () => {
    findFirst.mockResolvedValue({ id: 'conversation-1' });

    await expect(
      canSubscribeToResource(
        { sub: 'admin-1', role: 'ADMIN' },
        { resource: 'conversation', resourceId: 'conversation-1' },
      ),
    ).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'conversation-1' },
      select: { id: true },
    });
  });


  it('emits a conversation message only to authorized sockets in the conversation room', async () => {
    const socketEmit = vi.fn();
    const io = {
      in: vi.fn().mockReturnValue({
        fetchSockets: vi.fn().mockResolvedValue([
          {
            data: { user: { sub: 'customer-1', role: 'CUSTOMER' } },
            emit: socketEmit,
          },
        ]),
      }),
    } as unknown as Parameters<typeof emitConversationMessage>[0];
    findFirst.mockResolvedValue({ id: 'conversation-1' });

    await emitConversationMessage(io, 'conversation-1', {
      messageId: 'msg-1',
      conversationId: 'conversation-1',
      senderType: 'CUSTOMER',
      senderId: 'customer-1',
      content: 'hello',
      createdAt: '2026-10-08T00:00:00.000Z',
    });

    expect(io.in).toHaveBeenCalledWith('conversation:conversation-1');
    expect(socketEmit).toHaveBeenCalledWith('conversation_message', expect.objectContaining({
      messageId: 'msg-1',
      conversationId: 'conversation-1',
    }));
  });

  it('emits ticket updates and assignments only through their spec events', () => {
    const io = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    } as unknown as Parameters<typeof emitTicketUpdated>[0];

    emitTicketUpdated(io, ['user-1'], { ticketId: 'ticket-1', status: 'RESOLVED' });
    emitAgentAssigned(io, ['user-1'], { ticketId: 'ticket-1', agentId: 'agent-1' });

    expect(io.emit).toHaveBeenNthCalledWith(1, 'ticket_updated', {
      ticketId: 'ticket-1',
      status: 'RESOLVED',
    });
    expect(io.emit).toHaveBeenNthCalledWith(2, 'agent_assigned', {
      ticketId: 'ticket-1',
      agentId: 'agent-1',
    });
  });
});