CREATE TYPE "ConversationTopic" AS ENUM ('ACCOUNTS', 'REFUNDS', 'SECURITY', 'SHIPPING', 'OTHER');

ALTER TABLE "conversations"
ADD COLUMN "topic" "ConversationTopic";

ALTER TABLE "conversation_feedback"
ADD CONSTRAINT "conversation_feedback_rating_check"
CHECK ("rating" >= 1 AND "rating" <= 5);

UPDATE "conversations" AS c
SET "resolvedByAI" = TRUE
WHERE c.status IN ('RESOLVED', 'CLOSED')
  AND NOT EXISTS (
    SELECT 1
    FROM "tickets" t
    WHERE t."conversationId" = c.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "messages" m
    WHERE m."conversationId" = c.id
      AND m."senderType" = 'AGENT'
  );

UPDATE "conversations" AS c
SET "resolvedByAI" = FALSE
WHERE c.status IN ('RESOLVED', 'CLOSED')
  AND (
    EXISTS (
      SELECT 1
      FROM "tickets" t
      WHERE t."conversationId" = c.id
    )
    OR EXISTS (
      SELECT 1
      FROM "messages" m
      WHERE m."conversationId" = c.id
        AND m."senderType" = 'AGENT'
    )
  );
