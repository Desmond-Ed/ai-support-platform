import type { FormEvent, KeyboardEvent } from 'react';
import { Send, UserRound } from 'lucide-react';

type ComposerProps = {
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onRequestHandoff: () => void;
  isSending: boolean;
  isHandingOff: boolean;
  disabled?: boolean;
};

export function Composer({
  draft,
  onDraftChange,
  onSubmit,
  onRequestHandoff,
  isSending,
  isHandingOff,
  disabled = false,
}: ComposerProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!disabled && !isSending && draft.trim()) {
        event.currentTarget.form?.requestSubmit();
      }
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3 sm:px-6"
    >
      <div className="mx-auto max-w-[720px]">
        <label htmlFor="customer-chat-composer" className="sr-only">
          Message
        </label>
        <textarea
          id="customer-chat-composer"
          data-testid="chat-input"
          aria-label="Message"
          rows={2}
          disabled={disabled || isSending}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about your account, order, or refund..."
          className="w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
        />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <button
            data-testid="chat-handoff"
            type="button"
            disabled={disabled || isHandingOff}
            onClick={onRequestHandoff}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <UserRound className="h-3.5 w-3.5 text-[var(--status-waiting-fg)]" aria-hidden="true" />
            {isHandingOff ? 'Contacting…' : 'Talk to a person'}
          </button>

          <button
            data-testid="chat-send"
            type="submit"
            disabled={disabled || isSending || !draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {isSending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </form>
  );
}
