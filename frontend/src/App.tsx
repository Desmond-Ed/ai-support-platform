import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  configureAuthHandlers,
  type AgentQueueAnalytics,
  type AnalyticsOverview,
  type Notification,
  type Ticket,
} from './services/api';
import { createSocket } from './services/socket';
import { CustomerChat } from './components/CustomerChat';
import { OperationsDashboard } from './components/admin/OperationsDashboard';

function App() {
  // Access token lives in memory only (never localStorage/sessionStorage);
  // reloads rehydrate via the httpOnly refresh-token cookie.
  const [token, setToken] = useState('');
  const [role, setRole] = useState('');
  const [userId, setUserId] = useState('');
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const sessionVersionRef = useRef(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [agentQueue, setAgentQueue] = useState<AgentQueueAnalytics | null>(null);
  const [error, setError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Ticket['priority']>('MEDIUM');
  const [isCreatingTicket, setIsCreatingTicket] = useState(false);
  const [isSocketConnected, setIsSocketConnected] = useState(false);

  function clearLocalSession() {
    setToken('');
    setRole('');
    setUserId('');
    setIsRestoringSession(false);
    setOverview(null);
    setAgentQueue(null);
    setNotifications([]);
    setTickets([]);
    setIsSocketConnected(false);
  }

  useEffect(() => {
    configureAuthHandlers({
      onTokenRefreshed: (nextToken) => {
        setToken(nextToken);
      },
      onSessionExpired: () => {
        sessionVersionRef.current += 1;
        clearLocalSession();
      },
    });
    return () => configureAuthHandlers(null);
  }, []);

  useEffect(() => {
    let active = true;
    const versionAtStart = sessionVersionRef.current;

    api.restoreSession()
      .then((session) => {
        if (!active || sessionVersionRef.current !== versionAtStart) return;
        if (session) {
          setToken(session.accessToken);
          setRole(session.user.role);
          setUserId(session.user.id);
        }
      })
      .catch(() => {
        // Anonymous visitors or expired cookies stay signed out cleanly.
      })
      .finally(() => {
        if (active && sessionVersionRef.current === versionAtStart) {
          setIsRestoringSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!token) return;

    let active = true;
    api.notifications(token)
      .then((notificationResponse) => active && setNotifications(notificationResponse.notifications))
      .catch((requestError: Error) => active && setError(requestError.message));

    api.tickets(token, role)
      .then((ticketResponse) => active && setTickets(ticketResponse.tickets))
      .catch((requestError: Error) => active && setError(requestError.message));
    if (role === 'AGENT') {
      api.agentQueueAnalytics(token)
        .then((queue) => active && setAgentQueue(queue))
        .catch((requestError: Error) => active && setError(requestError.message));
    }
    if (role === 'ADMIN') {
      api.analytics(token)
        .then((analyticsResponse) => active && setOverview(analyticsResponse.overview))
        .catch((requestError: Error) => active && setError(requestError.message));
    }

    const socket = createSocket(token);
    socket.on('connect', () => {
      if (active) setIsSocketConnected(true);
    });
    socket.on('disconnect', () => {
      if (active) setIsSocketConnected(false);
    });
    socket.on('connect_error', (socketError) => {
      if (!active) return;
      setIsSocketConnected(false);
      if (/unauthorized|expired|token|auth/i.test(socketError.message)) {
        void api.refreshAccessToken().then((nextToken) => {
          if (!active) return;
          if (!nextToken) {
            sessionVersionRef.current += 1;
            clearLocalSession();
          }
        });
      }
    });
    socket.on('notification', (event) => {
      setNotifications((current) => [
        {
          id: `realtime-${Date.now()}`,
          type: event.type,
          payload: { message: event.message, resourceId: event.resourceId },
          read: false,
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
    });

    return () => {
      active = false;
      setIsSocketConnected(false);
      socket.disconnect();
    };
  }, [token, role]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRestoringSession) return;
    setError('');
    setIsLoggingIn(true);

    try {
      const response = await api.login(email.trim(), password);
      sessionVersionRef.current += 1;
      setToken(response.accessToken);
      setRole(response.user.role);
      setUserId(response.user.id);
      setIsRestoringSession(false);
      setPassword('');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in');
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function logout() {
    sessionVersionRef.current += 1;
    try {
      await api.logout();
    } catch {
      // The local session is still cleared so a network failure cannot trap the user.
    }
    clearLocalSession();
  }

  async function markAllRead() {
    if (!token) return;
    try {
      await api.markAllNotificationsRead(token);
      setNotifications((current) => current.map((notification) => ({ ...notification, read: true })));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : 'Unable to mark notifications read');
    }
  }

  async function createTicket(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (!token) return;
      setError('');
      setIsCreatingTicket(true);
      try {
        const { conversation } = await api.createConversation(token);
        const response = await api.createTicket(token, { conversationId: conversation.id, subject, description, priority });
        setTickets((current) => [response.ticket, ...current]);
        setSubject('');
        setDescription('');
        setPriority('MEDIUM');
      } catch (ticketError) {
        setError(ticketError instanceof Error ? ticketError.message : 'Unable to create ticket');
      } finally {
        setIsCreatingTicket(false);
      }
  }

    async function updateStatus(ticketId: string, status: Ticket['status']) {
      if (!token) return;
      try {
        const response = await api.updateTicketStatus(token, ticketId, status);
        setTickets((current) => current.map((ticket) => (ticket.id === ticketId ? response.ticket : ticket)));
      } catch (statusError) {
        setError(statusError instanceof Error ? statusError.message : 'Unable to update ticket');
      }
  }

    async function assignToMe(ticketId: string) {
      if (!token || !userId) return;
      try {
        await api.assignTicket(token, ticketId, userId);
        setError('');
      } catch (assignmentError) {
        setError(assignmentError instanceof Error ? assignmentError.message : 'Unable to assign ticket');
      }
  }

  return (
    <main
      data-testid="app-shell"
      data-authenticated={token ? 'true' : 'false'}
      data-session-ready={isRestoringSession ? 'false' : 'true'}
      data-role={role || 'anonymous'}
      data-socket-connected={isSocketConnected ? 'true' : 'false'}
      className={`min-h-screen px-6 py-10 ${role === 'CUSTOMER' ? 'bg-ground text-ink' : 'bg-slate-950 text-slate-100'}`}
    >
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-cyan-300">Support operations</p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight">Command center</h1>
          </div>
          {token ? (
            <button className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-cyan-400" onClick={logout}>
              Sign out
            </button>
          ) : (
            <form className="flex flex-wrap justify-end gap-2" onSubmit={login}>
              <input
                aria-label="Email"
                className="w-52 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-cyan-400 disabled:opacity-60"
                disabled={isRestoringSession || isLoggingIn}
                placeholder="Email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <input
                aria-label="Password"
                className="w-44 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-cyan-400 disabled:opacity-60"
                disabled={isRestoringSession || isLoggingIn}
                placeholder="Password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button
                className="rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-60"
                disabled={isRestoringSession || isLoggingIn}
                type="submit"
              >
                {isRestoringSession ? 'Checking session...' : isLoggingIn ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          )}
        </header>

        {error && <p className="mb-6 rounded-lg border border-rose-400/40 bg-rose-400/10 p-4 text-rose-200">{error}</p>}
        {!token && <p className="mb-6 text-slate-400">Sign in to load live operations data.</p>}
        {token && role === 'CUSTOMER' && <p className="mb-6 text-slate-400">Signed in as a customer. Notifications are available; operations analytics require an agent account.</p>}
        {token && role === 'CUSTOMER' && <CustomerChat token={token} />}

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {role === 'AGENT' ? (
            <>
              <Metric label="Open queue" value={agentQueue?.open ?? '-'} />
              <Metric label="In-progress queue" value={agentQueue?.inProgress ?? '-'} />
              <Metric label="Unread notifications" value={notifications.filter((item) => !item.read).length} />
            </>
          ) : role === 'ADMIN' ? (
            <>
              <Metric label="Conversations" value={overview?.conversations ?? '-'} />
              <Metric label="Resolved by AI" value={overview ? `${Math.round(overview.aiResolutionRate)}%` : '-'} />
              <Metric label="AI resolutions" value={overview?.resolvedByAI ?? '-'} />
              <Metric label="Unread notifications" value={overview?.unreadNotifications ?? notifications.filter((item) => !item.read).length} />
            </>
          ) : (
            <Metric label="Unread notifications" value={notifications.filter((item) => !item.read).length} />
          )}
        </section>

        <section className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          {role === 'CUSTOMER' && (
            <form className="rounded-xl border border-cyan-400/30 bg-slate-900/70 p-5 lg:col-span-2" onSubmit={createTicket}>
              <h2 className="text-lg font-semibold">Create a support ticket</h2>
              <p className="mt-1 text-sm text-slate-400">Describe the issue and our support team will pick it up.</p>
              <div className="mt-4 grid gap-3 md:grid-cols-[1fr_160px]">
                <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400" placeholder="What do you need help with?" value={subject} onChange={(event) => setSubject(event.target.value)} required />
                <select className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400" value={priority} onChange={(event) => setPriority(event.target.value as Ticket['priority'])}>
                  {(['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const).map((item) => <option key={item}>{item}</option>)}
                </select>
              </div>
              <textarea className="mt-3 min-h-24 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400" placeholder="Add details (optional)" value={description} onChange={(event) => setDescription(event.target.value)} />
              <button className="mt-3 rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-60" disabled={isCreatingTicket} type="submit">{isCreatingTicket ? 'Creating...' : 'Create ticket'}</button>
            </form>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div><h2 className="text-lg font-semibold">{role === 'CUSTOMER' ? 'Your tickets' : 'Assigned ticket queue'}</h2><p className="mt-1 text-sm text-slate-500">{tickets.length} ticket{tickets.length === 1 ? '' : 's'}</p></div>
            </div>
            <div className="space-y-3">
              {tickets.length === 0 && <p className="text-sm text-slate-500">No tickets yet.</p>}
              {tickets.map((ticket) => (
                <article
                  data-testid="ticket-card"
                  data-ticket-id={ticket.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-4"
                  key={ticket.id}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-medium">{ticket.subject}</h3><p className="mt-1 text-sm text-slate-400">{ticket.description || 'No description provided.'}</p></div><span className="rounded-full border border-cyan-400/40 px-2 py-1 text-xs text-cyan-200">{ticket.priority}</span></div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span>Created {new Date(ticket.createdAt).toLocaleString()}</span><span className="text-slate-700">|</span><span>{ticket.status.replace('_', ' ')}</span>{role !== 'CUSTOMER' && <><button className="ml-auto rounded border border-slate-700 px-2 py-1 text-slate-300 hover:border-cyan-400" onClick={() => assignToMe(ticket.id)}>Assign to me</button><select className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300" value={ticket.status} onChange={(event) => updateStatus(ticket.id, event.target.value as Ticket['status'])}>{(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const).map((item) => <option key={item}>{item}</option>)}</select></>}</div>
                </article>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">Notifications</h2><button className="text-sm text-cyan-300 hover:text-cyan-200" onClick={markAllRead} disabled={!token}>Mark all read</button></div>
            <div className="space-y-3">{notifications.length === 0 && <p className="text-sm text-slate-500">No notifications yet.</p>}{notifications.slice(0, 8).map((notification) => <article
              data-testid="notification"
              data-notification-id={notification.id}
              data-notification-type={notification.type}
              data-resource-id={notification.payload.resourceId ?? ''}
              data-read={notification.read ? 'true' : 'false'}
              className={`border-l-2 px-3 py-2 ${notification.read ? 'border-slate-700' : 'border-cyan-300'}`}
              key={notification.id}
            ><p className="text-sm">{notification.payload.message || notification.type}</p><p className="mt-1 text-xs text-slate-500">{new Date(notification.createdAt).toLocaleString()}</p></article>)}</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5"><h2 className="text-lg font-semibold">Ticket analytics</h2><div className="mt-4 space-y-3">{overview?.ticketsByStatus.map((item) => <div className="flex items-center justify-between text-sm" key={item.status}><span className="text-slate-400">{item.status.replace('_', ' ')}</span><span className="font-semibold">{item._count._all}</span></div>) || <p className="text-sm text-slate-500">Analytics appear for agents and admins.</p>}</div></div>
        </section>

        {token && role === 'ADMIN' && (
          <OperationsDashboard role={role} token={token} />
        )}
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5">
      <p className="text-sm text-slate-400">{label}</p>
      <p className="mt-3 text-3xl font-semibold text-cyan-200">{value}</p>
    </div>
  );
}

export default App
