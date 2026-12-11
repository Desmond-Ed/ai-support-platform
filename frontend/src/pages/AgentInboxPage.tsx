import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Ticket } from '../services/api';
import { useAuth } from '../context/AuthContext';

export function AgentInboxPage() {
  const { token, role, userId } = useAuth();
  const queryClient = useQueryClient();

  const { data: tickets = [], isLoading, error } = useQuery({
    queryKey: ['agent-tickets', role],
    queryFn: async () => (await api.tickets(token, role)).tickets,
    enabled: Boolean(token),
  });

  async function assignToMe(ticketId: string) {
    if (!token || !userId) return;
    await api.assignTicket(token, ticketId, userId);
    await queryClient.invalidateQueries({ queryKey: ['agent-tickets'] });
  }

  async function updateStatus(ticketId: string, status: Ticket['status']) {
    if (!token) return;
    await api.updateTicketStatus(token, ticketId, status);
    await queryClient.invalidateQueries({ queryKey: ['agent-tickets'] });
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">Assigned ticket queue</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {tickets.length} ticket{tickets.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] p-3 text-sm text-[var(--status-danger-fg)]">
          {error instanceof Error ? error.message : 'Unable to load tickets'}
        </p>
      )}

      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading assigned tickets...</p>
      ) : tickets.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-sm text-[var(--text-muted)]">
          No tickets assigned yet.
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => (
            <article
              key={ticket.id}
              data-testid="ticket-card"
              data-ticket-id={ticket.id}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">{ticket.subject}</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {ticket.description || 'No description provided.'}
                  </p>
                </div>
                <span className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-primary)]">
                  {ticket.priority}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <span>Created {new Date(ticket.createdAt).toLocaleString()}</span>
                <span>·</span>
                <span>{ticket.status.replace('_', ' ')}</span>
                <button
                  type="button"
                  onClick={() => void assignToMe(ticket.id)}
                  className="ml-auto rounded-md border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  Assign to me
                </button>
                <select
                  aria-label={`Status for ${ticket.subject}`}
                  value={ticket.status}
                  onChange={(event) => void updateStatus(ticket.id, event.target.value as Ticket['status'])}
                  className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2 py-1 text-xs text-[var(--text-primary)]"
                >
                  {(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const).map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
