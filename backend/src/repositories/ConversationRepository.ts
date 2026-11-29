import { prisma } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import type {
  Conversation,
  ConversationStatus,
  Message,
  Prisma,
} from '../generated/prisma/client.js';

type Db = Prisma.TransactionClient | typeof prisma;

export const ConversationRepository = {
  async findByCustomerId(customerId: string, db: Db = prisma): Promise<Conversation[]> {
    return db.conversation.findMany({
      where: { customerId },
      include: { feedback: { select: { rating: true, comment: true } } },
      orderBy: { updatedAt: 'desc' },
    }) as Promise<Conversation[]>;
  },

  async create(customerId: string, db: Db = prisma): Promise<Conversation> {
    return db.conversation.create({ data: { customerId } });
  },

  async findById(conversationId: string, db: Db = prisma): Promise<Conversation | null> {
    return db.conversation.findUnique({ where: { id: conversationId } });
  },

  async findByIdForCustomer(
    conversationId: string,
    customerId: string,
    db: Db = prisma,
  ): Promise<Conversation | null> {
    return db.conversation.findFirst({ where: { id: conversationId, customerId } });
  },

  async listMessages(conversationId: string, db: Db = prisma): Promise<Message[]> {
    const messages = await db.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return messages.reverse();
  },

  async createCustomerMessage(
    conversationId: string,
    customerId: string,
    content: string,
    db: Db = prisma,
  ): Promise<Message> {
    return db.message.create({
      data: {
        conversationId,
        senderType: 'CUSTOMER',
        senderId: customerId,
        content,
      },
    });
  },

  async createAiMessage(
    conversationId: string,
    content: string,
    metadata: {
      confidence: number | null;
      grounded: boolean | null;
      shouldEscalate: boolean;
    },
    db: Db = prisma,
  ): Promise<Message> {
    return db.message.create({
      data: {
        conversationId,
        senderType: 'AI',
        content,
        confidence: metadata.confidence,
        grounded: metadata.grounded,
        shouldEscalate: metadata.shouldEscalate,
      },
    });
  },

  async createSystemMessage(conversationId: string, content: string, db: Db = prisma): Promise<Message> {
    return db.message.create({
      data: {
        conversationId,
        senderType: 'SYSTEM',
        content,
      },
    });
  },

  async createAgentMessage(
    conversationId: string,
    agentId: string,
    content: string,
    db: Db = prisma,
  ): Promise<Message> {
    return db.message.create({
      data: {
        conversationId,
        senderType: 'AGENT',
        senderId: agentId,
        content,
      },
    });
  },

  async assignAgent(conversationId: string, agentId: string, db: Db = prisma): Promise<Conversation> {
    const conversation = await db.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      select: { status: true },
    });
    return db.conversation.update({
      where: { id: conversationId },
      data: {
        agentId,
        ...(conversation.status === 'ESCALATED' ? { status: 'WITH_AGENT' } : {}),
      },
    });
  },

  async updateStatus(
    conversationId: string,
    status: ConversationStatus,
    resolvedAt?: Date | null,
    db: Db = prisma,
  ): Promise<Conversation> {
    return db.conversation.update({
      where: { id: conversationId },
      data: {
        status,
        ...(typeof resolvedAt !== 'undefined' ? { resolvedAt } : {}),
      },
    });
  },

  async markResolved(
    conversationId: string,
    customerId: string,
  ): Promise<Conversation> {
    return prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.findFirst({
        where: { id: conversationId, customerId },
        include: { tickets: { select: { id: true } }, messages: { select: { senderType: true } } },
      });
      if (!conversation) {
        throw new AppError('Conversation not found', 404);
      }
      if (conversation.status === 'RESOLVED' || conversation.status === 'CLOSED') {
        return conversation;
      }

      const resolvedByAI =
        conversation.tickets.length === 0 &&
        !conversation.messages.some((message) => message.senderType === 'AGENT');

      return tx.conversation.update({
        where: { id: conversationId },
        data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedByAI },
      });
    });
  },

  async upsertFeedback(
    conversationId: string,
    customerId: string,
    rating: number,
    comment: string | null,
    db: Db = prisma,
  ) {
    return db.conversationFeedback.upsert({
      where: { conversationId },
      create: { conversationId, customerId, rating, comment },
      update: { rating, comment },
    });
  },
};