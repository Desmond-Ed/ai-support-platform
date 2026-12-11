import { Bot, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { ConversationMessage } from '../../services/api';
import { Message } from './Message';

const STARTER_TOPICS = [
  'What is your refund policy?',
  'How do I reset my account password?',
  'Can I cancel an order before it ships?',
  'I need to speak with a support specialist.',
] as const;

type MessageListProps = {
  messages: ConversationMessage[];
  isLoadingHistory: boolean;
  isSending: boolean;
  failedMessage: string | null;
  onRetrySend: () => void;
  onPickStarter: (prompt: string) => void;
};

export function MessageList({
  messages,
  isLoadingHistory,
  isSending,
  failedMessage,
  onRetrySend,
  onPickStarter,
}: MessageListProps) {
  return (
    <div aria-live="polite" className="space-y-3">
      {isLoadingHistory && messages.length === 0 && (
        <p className="py-12 text-center text-sm text-[var(--text-muted)]">
          Loading conversation history…
        </p>
      )}

      {!isLoadingHistory && messages.length === 0 && (
        <div className="my-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            How can we help today?
          </div>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Our AI assistant can answer questions from our verified support policies and help guide
            common account, shipping, and refund requests. If your issue needs account-specific
            changes or human review, we&apos;ll hand you off to a support specialist right away.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {STARTER_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => onPickStarter(topic)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
              >
                {topic}
              </button>
            ))}
          </div>
        </div>
      )}

      {messages.map((message) => (
        <Message key={message.id} message={message} />
      ))}

      {isSending && (
        <div
          data-testid="chat-thinking"
          className="flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3 text-sm text-[var(--text-secondary)]"
        >
          <Bot className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
          <span>AI assistant is thinking…</span>
        </div>
      )}

      {failedMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--status-danger-fg)]/20 bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-fg)]"
        >
          <span>Failed to send your message.</span>
          <button
            type="button"
            onClick={onRetrySend}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-danger-fg)]/30 bg-[var(--surface-panel)] px-2.5 py-1 text-xs font-semibold text-[var(--status-danger-fg)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
