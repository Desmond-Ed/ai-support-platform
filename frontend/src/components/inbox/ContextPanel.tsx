import { FileText, UserCheck } from 'lucide-react';
import type { ConversationMessage, Ticket } from '../../services/api';

type ContextPanelProps = {
  ticket: Ticket | null;
  messages: ConversationMessage[];
  availability: 'AVAILABLE' | 'BUSY' | 'OFFLINE';
  onAvailabilityChange: (status: 'AVAILABLE' | 'BUSY' | 'OFFLINE') => void;
  onAssignToMe: (ticketId: string) => void;
  onStatusChange: (ticketId: string, status: Ticket['status']) => void;
  isUpdating: boolean;
};

export function ContextPanel({
  ticket,
  messages,
  availability,
  onAvailabilityChange,
  onAssignToMe,
  onStatusChange,
  isUpdating,
}: ContextPanelProps) {
  const lastAiMessage = [...messages].reverse().find((m) => m.senderType === 'AI') ?? null;
  const aiSources = messages
    .filter((m) => m.senderType === 'AI' && Array.isArray(m.sources))
    .flatMap((m) => m.sources ?? []);

  return (
    <aside
      aria-label="Ticket context"
      className="flex w-full shrink-0 flex-col gap-4 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 lg:w-[340px] lg:border-l lg:border-t-0"
    >
      {/* Agent availability */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3">
        <label
          htmlFor="agent-availability"
          className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
        >
          Your availability
        </label>
        <select
          id="agent-availability"
          value={availability}
          onChange={(event) =>
            onAvailabilityChange(event.target.value as 'AVAILABLE' | 'BUSY' | 'OFFLINE')
          }
          className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="AVAILABLE">AVAILABLE</option>
          <option value="BUSY">BUSY</option>
          <option value="OFFLINE">OFFLINE</option>
        </select>
      </div>

      {!ticket ? (
        <p className="text-xs text-[var(--text-muted)]">Select a ticket to inspect its context.</p>
      ) : (
        <>
          {/* Handoff summary */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Handoff summary
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)]">
              {ticket.description || lastAiMessage?.content || 'Escalated for human agent review.'}
            </p>
            {lastAiMessage && ticket.description && lastAiMessage.content !== ticket.description && (
              <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">Last AI reply</p>
                <p className="mt-1 line-clamp-4 text-xs text-[var(--text-secondary)]">
                  {lastAiMessage.content}
                </p>
              </div>
            )}
          </section>

          {/* Sources the AI used */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Sources the AI used
            </h2>
            {aiSources.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {aiSources.map((source, index) => (
                  <li
                    key={`${source.title}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-1.5 truncate text-[var(--text-primary)]">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                      {source.title}
                    </span>
                    {typeof source.similarity === 'number' && (
                      <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                        {Math.round(source.similarity * 100)}% match
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                No source citations attached to this thread.
              </p>
            )}
          </section>

          {/* Ticket fields */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Ticket details
            </h2>
            <dl className="mt-2.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-muted)]">Priority</dt>
                <dd className="font-semibold text-[var(--text-primary)]">{ticket.priority}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[var(--text-muted)]">Status</dt>
                <dd>
                  <select
                    aria-label="Ticket status"
                    disabled={isUpdating}
                    value={ticket.status}
                    onChange={(event) =>
                      onStatusChange(ticket.id, event.target.value as Ticket['status'])
                    }
                    className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 py-1 text-xs text-[var(--text-primary)]"
                  >
                    {(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const).map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[var(--text-muted)]">Created</dt>
                <dd className="text-[var(--text-secondary)]">
                  {new Date(ticket.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              disabled={isUpdating}
              onClick={() => onAssignToMe(ticket.id)}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent-primary)] disabled:opacity-60"
            >
              <UserCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              Assign to me
            </button>
          </section>
        </>
      )}
    </aside>
  );
}
