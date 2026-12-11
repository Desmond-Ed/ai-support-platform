import { Bot, FileText, Info, UserCheck } from 'lucide-react';
import type { ConversationMessage } from '../../services/api';

type MessageProps = {
  message: ConversationMessage;
  agentName?: string | null;
};

export function Message({ message, agentName }: MessageProps) {
  if (message.senderType === 'SYSTEM') {
    return (
      <div
        data-testid="chat-message"
        data-sender-type="SYSTEM"
        className="my-2 flex items-center justify-center"
      >
        <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 text-xs text-[var(--text-secondary)]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span>{message.content}</span>
        </p>
      </div>
    );
  }

  if (message.senderType === 'CUSTOMER') {
    return (
      <article
        data-testid="chat-message"
        data-sender-type="CUSTOMER"
        className="flex justify-end"
      >
        <div className="w-full max-w-[85%] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-accent-tint)] px-4 py-3 sm:max-w-[75%]">
          <p className="mb-1 text-right text-xs font-medium text-[var(--text-muted)]">You</p>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text-primary)]">
            {message.content}
          </p>
        </div>
      </article>
    );
  }

  const isAgent = message.senderType === 'AGENT';
  const label = isAgent ? agentName || 'Support agent' : 'AI assistant';

  return (
    <article
      data-testid="chat-message"
      data-sender-type={message.senderType}
      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3.5"
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
        {isAgent ? (
          <UserCheck className="h-3.5 w-3.5 text-[var(--status-success-fg)]" aria-hidden="true" />
        ) : (
          <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
        )}
        <span>{label}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text-primary)]">
        {message.content}
      </p>

      {!isAgent && message.sources && message.sources.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {message.sources.map((source, idx) => (
            <span
              key={`${source.title}-${idx}`}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]"
            >
              <FileText className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
              Source: {source.title}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
