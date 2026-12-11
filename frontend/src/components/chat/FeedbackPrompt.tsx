import type { FormEvent } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { cn } from '../../utils/cn';

type FeedbackPromptProps = {
  rating: number;
  comment: string;
  submitted: boolean;
  isSubmitting: boolean;
  onRatingChange: (rating: number) => void;
  onCommentChange: (comment: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function FeedbackPrompt({
  rating,
  comment,
  submitted,
  isSubmitting,
  onRatingChange,
  onCommentChange,
  onSubmit,
}: FeedbackPromptProps) {
  return (
    <form
      data-testid="chat-feedback"
      onSubmit={onSubmit}
      className="my-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4"
    >
      {submitted ? (
        <p className="text-sm font-medium text-[var(--status-success-fg)]">
          Thanks for your feedback.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              How did we do?
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onRatingChange(5)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium',
                  rating >= 4
                    ? 'border-[var(--status-success-fg)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)]',
                )}
              >
                <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                Helpful
              </button>
              <button
                type="button"
                onClick={() => onRatingChange(2)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium',
                  rating > 0 && rating <= 2
                    ? 'border-[var(--status-danger-fg)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)]',
                )}
              >
                <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                Needs work
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1" role="group" aria-label="Conversation rating">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                data-testid={`chat-feedback-rating-${value}`}
                aria-label={`${value} out of 5`}
                aria-pressed={rating === value}
                onClick={() => onRatingChange(value)}
                className={cn(
                  'rounded px-1.5 py-0.5 text-lg transition',
                  rating >= value ? 'text-[var(--status-waiting-fg)]' : 'text-[var(--text-muted)]',
                )}
              >
                ★
              </button>
            ))}
          </div>

          <textarea
            data-testid="chat-feedback-comment"
            aria-label="Feedback comment"
            rows={2}
            value={comment}
            onChange={(event) => onCommentChange(event.target.value)}
            placeholder="Add a comment (optional)"
            className="mt-2.5 w-full resize-y rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            data-testid="chat-feedback-submit"
            type="submit"
            disabled={rating === 0 || isSubmitting}
            className="mt-2.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Submitting…' : 'Submit feedback'}
          </button>
        </>
      )}
    </form>
  );
}
