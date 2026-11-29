import { z } from 'zod';

export const createMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(10_000),
});

export const createAgentMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(10_000),
});

export const markResolvedSchema = z.object({}).strict();

export const createFeedbackSchema = z.object({
  rating: z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  comment: z.string().trim().max(1000, 'Comment must be 1000 characters or fewer').optional(),
});

export type CreateMessageInput = z.infer<typeof createMessageSchema>;
export type CreateAgentMessageInput = z.infer<typeof createAgentMessageSchema>;
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;