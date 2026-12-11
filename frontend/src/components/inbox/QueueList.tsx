import { useMemo } from 'react';
import type { Ticket } from '../../services/api';
import { cn } from '../../utils/cn';

export type QueueFilter = 'ALL' | 'OPEN' | 'IN_PROGRESS' | 'URGENT';

type QueueListProps = {
  tickets: Ticket[];
  selectedTicketId: string | null;
  filter: QueueFilter;
  onFilterChange: (next: QueueFilter) => void;
  onSelectTicket: (ticket: Ticket) => void;
  isLoading: boolean;
};

function relativeTime(iso: string): string {
  const diffMinutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${Math.round(diffHours / 24)}d ago`;
}

function priorityClass(priority: Ticket['priority']): string {
  if (priority === 'URGENT' || priority === 'HIGH') {
    return 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]';
  }
  if (priority === 'MEDIUM') {
    return 'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]';
  }
  return 'bg-[var(--surface-raised)] text-[var(--text-secondary)]';
}

export function QueueList({
  tickets,
  selectedTicketId,
  filter,
  onFilterChange,
  onSelectTicket,
  isLoading,
}: QueueListProps) {
  const openCount = useMemo(
    () => tickets.filter((t) => t.status === 'OPEN').length,
    [tickets],
  );
  const urgentCount = useMemo(
    () => tickets.filter((t) => t.priority === 'URGENT').length,
    [tickets],
  );

  const filteredTickets = useMemo(() => {
    if (filter === 'OPEN') return tickets.filter((t) => t.status === 'OPEN');
    if (filter === 'IN_PROGRESS') return tickets.filter((t) => t.status === 'IN_PROGRESS');
    if (filter === 'URGENT') return tickets.filter((t) => t.priority === 'URGENT');
    return tickets;
  }, [tickets, filter]);

  const chips: Array<{ key: QueueFilter; label: string; count?: number }> = [
    { key: 'ALL', label: 'Mine', count: tickets.length },
    { key: 'OPEN', label: 'Open', count: openCount },
    { key: 'IN_PROGRESS', label: 'In progress' },
    { key: 'URGENT', label: 'Urgent', count: urgentCount },
  ];

  return (
    <aside
      aria-label="Assigned ticket queue"
      className="flex w-full shrink-0 flex-col border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] lg:w-[320px] lg:border-b-0 lg:border-r"
    >
      <div className="border-b border-[var(--border-subtle)] p-3">
        <div className="flex items-center justify-between">
          <h1 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Assigned ticket queue
          </h1>
          <span className="text-[11px] text-[var(--text-muted)]">
            {filteredTickets.length} shown
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Queue filters">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-pressed={filter === chip.key}
              onClick={() => onFilterChange(chip.key)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition',
                filter === chip.key
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <span>{chip.label}</span>
              {typeof chip.count === 'number' && (
                <span className="opacity-80">({chip.count})</span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
        {isLoading && (
          <p className="p-4 text-xs text-[var(--text-muted)]">Loading assigned tickets…</p>
        )}
        {!isLoading && filteredTickets.length === 0 && (
          <p className="p-6 text-center text-xs text-[var(--text-muted)]">
            No tickets match this filter.
          </p>
        )}
        {filteredTickets.map((ticket) => {
          const isSelected = ticket.id === selectedTicketId;
          return (
            <button
              key={ticket.id}
              type="button"
              data-testid="ticket-card"
              data-ticket-id={ticket.id}
              onClick={() => onSelectTicket(ticket)}
              className={cn(
                'block w-full px-3.5 py-3 text-left transition',
                isSelected
                  ? 'bg-[var(--surface-raised)]'
                  : 'bg-transparent hover:bg-[var(--surface-raised)]/50',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {ticket.subject}
                </p>
                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                  {relativeTime(ticket.updatedAt)}
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                Customer #{ticket.customerId.slice(0, 8)}
              </p>
              <div className="mt-2 flex items-center gap-1.5">
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                    priorityClass(ticket.priority),
                  )}
                >
                  {ticket.priority}
                </span>
                <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                  {ticket.status.replace('_', ' ')}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
