import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  Bot,
  CheckCircle2,
  Command,
  PanelLeft,
  PanelRight,
  Send,
} from 'lucide-react';
import { CommandPalette } from '../components/inbox/CommandPalette';
import { ConfidenceBadge } from '../components/inbox/ConfidenceBadge';
import { ContextPanel } from '../components/inbox/ContextPanel';
import { QueueList, type QueueFilter } from '../components/inbox/QueueList';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, type ConversationMessage, type Ticket } from '../services/api';
import type { RealtimeEvents } from '../services/socket';
import { cn } from '../utils/cn';

function mergeMessages(
  current: ConversationMessage[],
  incoming: ConversationMessage[],
): ConversationMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function AgentInboxPage() {
  const { ticketId: routeTicketId } = useParams();
  const navigate = useNavigate();
  const { token, role, userId } = useAuth();
  const { socket, subscribeConversation } = useSocket();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<QueueFilter>('ALL');
  const [showQueue, setShowQueue] = useState(true);
  const [showContext, setShowContext] = useState(true);
  const [composerTab, setComposerTab] = useState<'reply' | 'note'>('reply');
  const [replyDraft, setReplyDraft] = useState('');
  const [availability, setAvailability] = useState<'AVAILABLE' | 'BUSY' | 'OFFLINE'>('AVAILABLE');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [hasNewMessageBelow, setHasNewMessageBelow] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);

  const { data: tickets = [], isLoading: isLoadingTickets } = useQuery({
    queryKey: ['agent-tickets', role],
    queryFn: async () => (await api.tickets(token, role)).tickets,
    enabled: Boolean(token),
  });

  const activeTicket =
    tickets.find((t) => t.id === routeTicketId) ?? tickets[0] ?? null;

  const { data: messages = [], isLoading: isLoadingMessages } = useQuery({
    queryKey: ['conversation-messages', activeTicket?.conversationId],
    queryFn: async () =>
      activeTicket ? (await api.getMessages(token, activeTicket.conversationId)).messages : [],
    enabled: Boolean(token && activeTicket?.conversationId),
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const invalidateTickets = () => {
      void queryClient.invalidateQueries({ queryKey: ['agent-tickets'] });
    };
    socket.on('ticket_updated', invalidateTickets);
    socket.on('agent_assigned', invalidateTickets);
    socket.on('notification', invalidateTickets);
    return () => {
      socket.off('ticket_updated', invalidateTickets);
      socket.off('agent_assigned', invalidateTickets);
      socket.off('notification', invalidateTickets);
    };
  }, [socket, queryClient]);

  useEffect(() => {
    const convId = activeTicket?.conversationId;
    if (!convId || !socket) return;

    const onMessage = (event: Parameters<RealtimeEvents['conversation_message']>[0]) => {
      if (event.conversationId !== convId) return;
      queryClient.setQueryData<ConversationMessage[]>(
        ['conversation-messages', convId],
        (current = []) =>
          mergeMessages(current, [
            {
              id: event.messageId,
              conversationId: event.conversationId,
              senderType: event.senderType,
              senderId: event.senderId,
              content: event.content,
              createdAt: event.createdAt,
            },
          ]),
      );
      const el = threadRef.current;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight > 120) {
        setHasNewMessageBelow(true);
      }
    };

    const unsubscribe = subscribeConversation(convId);
    socket.on('conversation_message', onMessage);
    return () => {
      socket.off('conversation_message', onMessage);
      unsubscribe();
    };
  }, [activeTicket?.conversationId, socket, subscribeConversation, queryClient]);

  const sendReplyMutation = useMutation({
    mutationFn: async (content: string) => {
      if (!activeTicket) throw new Error('No active ticket');
      return api.sendAgentMessage(token, activeTicket.conversationId, content);
    },
    onSuccess: (res) => {
      setReplyDraft('');
      if (activeTicket) {
        queryClient.setQueryData<ConversationMessage[]>(
          ['conversation-messages', activeTicket.conversationId],
          (current = []) => mergeMessages(current, [res.message]),
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['agent-tickets'] });
    },
  });

  const assignMutation = useMutation({
    mutationFn: (ticketId: string) => api.assignTicket(token, ticketId, userId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['agent-tickets'] }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ ticketId, status }: { ticketId: string; status: Ticket['status'] }) =>
      api.updateTicketStatus(token, ticketId, status),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['agent-tickets'] }),
  });

  function selectTicket(ticket: Ticket) {
    setHasNewMessageBelow(false);
    navigate(`/inbox/${ticket.id}`);
  }

  function jumpToNextTicket() {
    if (tickets.length === 0) return;
    const idx = activeTicket ? tickets.findIndex((t) => t.id === activeTicket.id) : -1;
    const next = tickets[(idx + 1) % tickets.length];
    if (next) selectTicket(next);
  }

  function handleSendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composerTab !== 'reply' || !replyDraft.trim() || !activeTicket) return;
    sendReplyMutation.mutate(replyDraft.trim());
  }

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] flex-1 flex-col lg:flex-row">
      {showQueue && (
        <QueueList
          tickets={tickets}
          selectedTicketId={activeTicket?.id ?? null}
          filter={filter}
          onFilterChange={setFilter}
          onSelectTicket={selectTicket}
          isLoading={isLoadingTickets}
        />
      )}

      {/* Middle thread pane */}
      <section className="flex min-w-0 flex-1 flex-col bg-[var(--surface-canvas)]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Toggle queue panel"
              onClick={() => setShowQueue((prev) => !prev)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {activeTicket ? activeTicket.subject : 'No ticket selected'}
              </h2>
              {activeTicket && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  {activeTicket.status.replace('_', ' ')} · Priority {activeTicket.priority}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Command className="h-3 w-3" aria-hidden="true" />
              Ctrl+K
            </button>
            <button
              type="button"
              aria-label="Toggle context panel"
              onClick={() => setShowContext((prev) => !prev)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Thread messages */}
        <div
          ref={threadRef}
          aria-live="polite"
          onScroll={() => {
            const el = threadRef.current;
            if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 60) {
              setHasNewMessageBelow(false);
            }
          }}
          className="relative flex-1 space-y-3 overflow-y-auto p-4"
        >
          {!activeTicket ? (
            <p className="py-12 text-center text-xs text-[var(--text-muted)]">
              Select a ticket from the queue to view its conversation thread.
            </p>
          ) : isLoadingMessages ? (
            <p className="py-12 text-center text-xs text-[var(--text-muted)]">Loading messages…</p>
          ) : (
            messages.map((msg) => {
              if (msg.senderType === 'SYSTEM') {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {msg.content}
                    </span>
                  </div>
                );
              }
              const isAi = msg.senderType === 'AI';
              const isAgent = msg.senderType === 'AGENT';
              return (
                <article
                  key={msg.id}
                  data-testid="inbox-message"
                  data-sender-type={msg.senderType}
                  className={cn(
                    'rounded-xl border px-3.5 py-3 text-xs leading-relaxed',
                    isAgent
                      ? 'border-[var(--accent-primary)]/40 bg-[var(--surface-accent-tint)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-panel)]',
                  )}
                >
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                    {isAi && <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {isAi ? 'AI assistant' : isAgent ? 'Agent' : 'Customer'}
                    </span>
                    {isAi && <ConfidenceBadge score={msg.confidence} />}
                    {isAi && (
                      <span className="text-[var(--text-muted)]">
                        {msg.sources?.length ?? 0} source{(msg.sources?.length ?? 0) === 1 ? '' : 's'}
                      </span>
                    )}
                    <span className="ml-auto text-[var(--text-muted)]">
                      {new Date(msg.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-[var(--text-primary)]">
                    {msg.content}
                  </p>
                </article>
              );
            })
          )}

          {hasNewMessageBelow && (
            <button
              type="button"
              onClick={() => {
                threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' });
                setHasNewMessageBelow(false);
              }}
              className="sticky bottom-3 mx-auto flex items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] shadow-md"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              New message
            </button>
          )}
        </div>

        {/* Bottom composer */}
        <form
          onSubmit={handleSendReply}
          className="border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3"
        >
          <div className="mb-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setComposerTab('reply')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium',
                composerTab === 'reply'
                  ? 'bg-[var(--surface-raised)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
              )}
            >
              Reply
            </button>
            <button
              type="button"
              disabled
              title="Internal notes require backend support (reported in Phase 0 audit)"
              onClick={() => setComposerTab('note')}
              className="cursor-not-allowed rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] opacity-50"
            >
              Internal note (backend pending)
            </button>
          </div>

          <textarea
            aria-label="Agent reply"
            rows={2}
            disabled={!activeTicket || sendReplyMutation.isPending}
            value={replyDraft}
            onChange={(event) => setReplyDraft(event.target.value)}
            placeholder={
              activeTicket ? 'Write a reply to the customer…' : 'Select a ticket to reply'
            }
            className="w-full resize-y rounded-lg border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={!activeTicket || activeTicket.status === 'RESOLVED' || statusMutation.isPending}
              onClick={() =>
                activeTicket && statusMutation.mutate({ ticketId: activeTicket.id, status: 'RESOLVED' })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-success-fg)]/40 bg-[var(--status-success-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--status-success-fg)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Resolve ticket
            </button>

            <button
              type="submit"
              disabled={!activeTicket || !replyDraft.trim() || sendReplyMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {sendReplyMutation.isPending ? 'Sending…' : 'Send reply'}
            </button>
          </div>
        </form>
      </section>

      {showContext && (
        <ContextPanel
          ticket={activeTicket}
          messages={messages}
          availability={availability}
          onAvailabilityChange={(next) => {
            setAvailability(next);
            void api.updateAgentAvailability(token, next);
          }}
          onAssignToMe={(id) => assignMutation.mutate(id)}
          onStatusChange={(ticketId, status) => statusMutation.mutate({ ticketId, status })}
          isUpdating={assignMutation.isPending || statusMutation.isPending}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        hasActiveTicket={Boolean(activeTicket)}
        onAssignToMe={() => activeTicket && assignMutation.mutate(activeTicket.id)}
        onResolveTicket={() =>
          activeTicket && statusMutation.mutate({ ticketId: activeTicket.id, status: 'RESOLVED' })
        }
        onNextTicket={jumpToNextTicket}
      />
    </div>
  );
}
