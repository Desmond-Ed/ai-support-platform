import { Link, Outlet } from 'react-router';
import { Inbox, LogOut, Shield, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

export function AgentLayout() {
  const { user, role, logout } = useAuth();
  const { isConnected } = useSocket();

  return (
    <div
      data-theme="dark"
      className="flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]"
    >
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4">
        <div className="flex items-center gap-4">
          <Link to="/inbox" className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Inbox className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            Agent Inbox
          </Link>
          {role === 'ADMIN' && (
            <Link
              to="/admin/analytics"
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Console
            </Link>
          )}
        </div>

        <div className="flex items-center gap-3">
          {user?.name && (
            <span className="hidden text-xs text-[var(--text-secondary)] sm:inline">{user.name}</span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2.5 py-1 text-xs text-[var(--text-secondary)]">
            {isConnected ? (
              <Wifi className="h-3 w-3 text-[var(--status-success-fg)]" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3 w-3 text-[var(--status-waiting-fg)]" aria-hidden="true" />
            )}
            {isConnected ? 'Live' : 'Offline'}
          </span>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-raised)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>
    </div>
  );
}
