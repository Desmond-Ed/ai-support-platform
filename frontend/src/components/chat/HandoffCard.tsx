import { useState } from 'react';
import { Check, Pencil, UserRound } from 'lucide-react';

export type HandoffCardProps = {
  degraded?: boolean;
  reason?: string;
  summary: string;
  estimatedWaitMinutes?: number | null;
  onConfirmSummary?: () => void;
  onUpdateSummary?: (nextSummary: string) => void;
};

export function HandoffCard({
  degraded = false,
  reason,
  summary,
  estimatedWaitMinutes,
  onConfirmSummary,
  onUpdateSummary,
}: HandoffCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftSummary, setDraftSummary] = useState(summary);
  const [confirmed, setConfirmed] = useState(false);

  const displayReason = degraded
    ? "The assistant is unavailable, so I've alerted a person"
    : reason || 'A support specialist will review your conversation and follow up here.';

  function handleSave() {
    const trimmed = draftSummary.trim();
    if (trimmed) {
      onUpdateSummary?.(trimmed);
    }
    setIsEditing(false);
    setConfirmed(true);
  }

  function handleConfirm() {
    setConfirmed(true);
    onConfirmSummary?.();
  }

  return (
    <section
      data-testid="chat-banner"
      aria-label="Human agent handoff"
      className="my-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 shadow-xs"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]">
          <UserRound className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            I&apos;m bringing in a person
          </h3>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{displayReason}</p>

          <div className="mt-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-muted)]">
              Here&apos;s what I&apos;ll pass on
            </p>
            {isEditing ? (
              <div className="mt-2 space-y-2">
                <textarea
                  aria-label="Edit handoff summary"
                  rows={3}
                  value={draftSummary}
                  onChange={(event) => setDraftSummary(event.target.value)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] p-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSave}
                    className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
                  >
                    Save summary
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftSummary(summary);
                      setIsEditing(false);
                    }}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--text-primary)]">
                {draftSummary || 'Customer requested assistance from a human support agent.'}
              </p>
            )}
          </div>

          {!isEditing && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {confirmed ? 'Summary confirmed' : 'Looks right'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftSummary(draftSummary || summary);
                  setIsEditing(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-raised)]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit summary
              </button>
            </div>
          )}

          {typeof estimatedWaitMinutes === 'number' && estimatedWaitMinutes > 0 && (
            <p className="mt-3 text-xs text-[var(--text-muted)]">
              Estimated wait: about {estimatedWaitMinutes} minutes. You can keep chatting with the
              assistant meanwhile.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
