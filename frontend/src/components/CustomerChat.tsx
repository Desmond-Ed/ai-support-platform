import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CheckCircle2, Menu, Plus, WifiOff, X } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { api, type Conversation, type ConversationMessage } from '../services/api';
import type { RealtimeEvents } from '../services/socket';
import { cn } from '../utils/cn';
import { Composer } from './chat/Composer';
import { FeedbackPrompt } from './chat/FeedbackPrompt';
import { HandoffCard } from './chat/HandoffCard';
import { MessageList } from './chat/MessageList';
import { StatusStrip } from './chat/StatusStrip';

function mergeMessages(
  current: ConversationMessage[],
  incoming: ConversationMessage[],
): ConversationMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(
    (left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt),
  );
}

function statusPillClass(status: Conversation['status']): string {
  if (status === 'ESCALATED' || status === 'WITH_AGENT') {
    return 'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]';
  }
  if (status === 'RESOLVED' || status === 'CLOSED') {
    return 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]';
  }
  return 'bg-[var(--surface-raised)] text-[var(--text-secondary)]';
}

export function CustomerChat({ token }: { token: string }) {
  const { conversationId: routeConversationId } = useParams();
  const navigate = useNavigate();
  const { socket, isConnected, subscribeConversation } = useSocket();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(routeConversationId ?? null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [failedDraft, setFailedDraft] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isHandingOff, setIsHandingOff] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [error, setError] = useState('');
  const [degraded, setDegraded] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState(0);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;
  const showHandoff =
    degraded || activeConversation?.status === 'ESCALATED' || activeConversation?.status === 'WITH_AGENT';
  const latestCustomerSummary =
    [...messages].reverse().find((m) => m.senderType === 'CUSTOMER')?.content ??
    'Customer requested assistance from a human support agent.';

  useEffect(() => {
    let active = true;
    api
      .listConversations(token)
      .then(({ conversations: loaded }) => {
        if (!active) return;
        setConversations(loaded);
        const preferred =
          (routeConversationId && loaded.some((c) => c.id === routeConversationId)
            ? routeConversationId
            : loaded[0]?.id) ?? null;
        setActiveId((current) => current ?? preferred);
        setIsLoadingHistory(Boolean(preferred));
      })
      .catch((err: Error) => active && setError(err.message))
      .finally(() => active && setIsLoading(false));
    return () => {
      active = false;
    };
  }, [token, routeConversationId]);

  useEffect(() => {
    if (!activeId) return;
    let active = true;
    const convId = activeId;

    const handleMessage = (event: Parameters<RealtimeEvents['conversation_message']>[0]) => {
      if (event.conversationId !== convId) return;
      setMessages((current) =>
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
    };

    const refreshHistory = async () => {
      try {
        const { messages: history } = await api.getMessages(token, convId);
        if (active) setMessages((current) => mergeMessages(current, history));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load conversation.');
      } finally {
        if (active) setIsLoadingHistory(false);
      }
    };

    const unsubscribe = subscribeConversation(convId, (ok) => {
      if (!active) return;
      setIsSubscribed(ok);
      if (!ok && socket?.connected) setError('Unable to subscribe to this conversation.');
    });

    socket?.on('conversation_message', handleMessage);
    void refreshHistory();

    return () => {
      active = false;
      setIsSubscribed(false);
      socket?.off('conversation_message', handleMessage);
      unsubscribe();
    };
  }, [activeId, token, socket, subscribeConversation]);

  function selectConversation(conversationId: string) {
    const conv = conversations.find((c) => c.id === conversationId);
    setActiveId(conversationId);
    setMessages([]);
    setError('');
    setDegraded(false);
    setFailedDraft(null);
    setIsLoadingHistory(true);
    setFeedbackRating(conv?.feedback?.rating ?? 0);
    setFeedbackComment(conv?.feedback?.comment ?? '');
    setFeedbackSubmitted(Boolean(conv?.feedback));
    setRailOpen(false);
    navigate(`/chat/${conversationId}`, { replace: true });
  }

  async function createConversation() {
    setError('');
    setIsCreating(true);
    try {
      const { conversation } = await api.createConversation(token);
      setConversations((current) => [conversation, ...current]);
      setActiveId(conversation.id);
      setMessages([]);
      setDegraded(false);
      setFailedDraft(null);
      setFeedbackRating(0);
      setFeedbackComment('');
      setFeedbackSubmitted(false);
      setRailOpen(false);
      navigate(`/chat/${conversation.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create conversation.');
    } finally {
      setIsCreating(false);
    }
  }

  async function sendContent(content: string) {
    if (!activeConversation || !content.trim() || isSending) return;
    setError('');
    setFailedDraft(null);
    setIsSending(true);
    try {
      const response = await api.sendMessage(token, activeConversation.id, content.trim());
      setMessages((current) => mergeMessages(current, [response.customerMessage, response.assistantMessage]));
      setDegraded(Boolean(response.degraded) || response.assistantMessage.senderType === 'SYSTEM');
      setDraft('');
      const { conversations: refreshed } = await api.listConversations(token);
      setConversations(refreshed);
    } catch (err) {
      setFailedDraft(content.trim());
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setIsSending(false);
    }
  }

  function handleSendSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendContent(draft);
  }

  async function requestHandoff() {
    if (!activeConversation || isHandingOff) return;
    setError('');
    setIsHandingOff(true);
    try {
      const { conversation } = await api.requestHandoff(token, activeConversation.id);
      setConversations((current) => current.map((c) => (c.id === conversation.id ? conversation : c)));
      setDegraded(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to contact a support agent.');
    } finally {
      setIsHandingOff(false);
    }
  }

  async function markResolved() {
    if (!activeConversation || isResolving) return;
    setError('');
    setIsResolving(true);
    try {
      const { conversation } = await api.markResolved(token, activeConversation.id);
      setConversations((current) => current.map((c) => (c.id === conversation.id ? conversation : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resolve conversation.');
    } finally {
      setIsResolving(false);
    }
  }

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation || feedbackRating === 0 || isSubmittingFeedback) return;
    setError('');
    setIsSubmittingFeedback(true);
    try {
      await api.submitFeedback(token, activeConversation.id, {
        rating: feedbackRating,
        ...(feedbackComment.trim() ? { comment: feedbackComment.trim() } : {}),
      });
      setFeedbackSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setIsSubmittingFeedback(false);
    }
  }

  return (
    <section
      data-testid="customer-chat"
      data-loaded={isLoading ? 'false' : 'true'}
      data-subscribed={isSubscribed ? 'true' : 'false'}
      aria-label="Customer support chat"
      className="flex min-h-[calc(100vh-4rem)] flex-1 bg-[var(--surface-canvas)] text-[var(--text-primary)]"
    >
      {/* Left rail: 264px on desktop, slide-over on mobile */}
      <aside
        aria-label="Conversation list"
        className={cn(
          'w-[264px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3',
          railOpen ? 'fixed inset-y-16 left-0 z-30 flex shadow-lg md:static md:shadow-none' : 'hidden md:flex',
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            data-testid="chat-new"
            type="button"
            disabled={isCreating}
            onClick={() => void createConversation()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {isCreating ? 'Creating…' : 'New conversation'}
          </button>
          <button
            type="button"
            aria-label="Close conversation list"
            onClick={() => setRailOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] md:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto">
          {isLoading && <p className="px-2 py-3 text-xs text-[var(--text-muted)]">Loading conversations…</p>}
          {!isLoading && conversations.length === 0 && (
            <p className="px-2 py-3 text-xs text-[var(--text-muted)]">No conversations yet.</p>
          )}
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              data-testid="chat-conversation"
              data-conversation-id={conversation.id}
              type="button"
              aria-pressed={conversation.id === activeId}
              onClick={() => selectConversation(conversation.id)}
              className={cn(
                'w-full rounded-lg border px-3 py-2.5 text-left transition',
                conversation.id === activeId
                  ? 'border-[var(--accent-primary)]/40 bg-[var(--surface-accent-tint)]'
                  : 'border-transparent bg-transparent hover:bg-[var(--surface-raised)]',
              )}
            >
              <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                Conversation {conversation.id.slice(0, 8)}
              </span>
              <span
                className={cn(
                  'mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium capitalize',
                  statusPillClass(conversation.status),
                )}
              >
                {conversation.status.replaceAll('_', ' ').toLowerCase()}
              </span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Main single-column chat pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        {!isConnected && (
          <div className="flex items-center justify-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--status-waiting-bg)] px-4 py-1.5 text-xs font-medium text-[var(--status-waiting-fg)]">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            Reconnecting to live updates…
          </div>
        )}

        {/* 72px header */}
        <div className="flex min-h-[72px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Open conversation list"
              onClick={() => setRailOpen(true)}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-primary)] md:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            {activeConversation ? (
              <StatusStrip status={activeConversation.status} />
            ) : (
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Your conversations</h2>
            )}
          </div>

          {activeConversation && (
            <button
              data-testid="chat-mark-resolved"
              type="button"
              disabled={
                activeConversation.status === 'RESOLVED' ||
                activeConversation.status === 'CLOSED' ||
                isResolving
              }
              onClick={() => void markResolved()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-success-fg)]/30 bg-[var(--status-success-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--status-success-fg)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {isResolving ? 'Resolving…' : 'This solved my problem'}
            </button>
          )}
        </div>

        {/* Scrollable centered max-720px thread */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-[720px]">
            {error && !failedDraft && (
              <p
                role="alert"
                className="mb-4 rounded-xl border border-[var(--status-danger-fg)]/20 bg-[var(--status-danger-bg)] px-4 py-2.5 text-sm text-[var(--status-danger-fg)]"
              >
                {error}
              </p>
            )}

            {activeConversation ? (
              <>
                <MessageList
                  messages={messages}
                  isLoadingHistory={isLoadingHistory}
                  isSending={isSending}
                  failedMessage={failedDraft}
                  onRetrySend={() => failedDraft && void sendContent(failedDraft)}
                  onPickStarter={(prompt) => setDraft(prompt)}
                />

                {showHandoff && (
                  <HandoffCard
                    degraded={degraded}
                    summary={latestCustomerSummary}
                    estimatedWaitMinutes={null}
                  />
                )}

                {(activeConversation.status === 'RESOLVED' ||
                  activeConversation.status === 'CLOSED') && (
                  <FeedbackPrompt
                    rating={feedbackRating}
                    comment={feedbackComment}
                    submitted={feedbackSubmitted}
                    isSubmitting={isSubmittingFeedback}
                    onRatingChange={setFeedbackRating}
                    onCommentChange={setFeedbackComment}
                    onSubmit={submitFeedback}
                  />
                )}
              </>
            ) : (
              <div className="my-12 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Start a conversation to get instant support.
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Ask our AI assistant anything about our policies, or request a human specialist at
                  any time.
                </p>
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => void createConversation()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {isCreating ? 'Creating…' : 'New conversation'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Docked composer */}
        <Composer
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={handleSendSubmit}
          onRequestHandoff={() => void requestHandoff()}
          isSending={isSending}
          isHandingOff={isHandingOff}
          disabled={!activeConversation}
        />
      </div>
    </section>
  );
}
