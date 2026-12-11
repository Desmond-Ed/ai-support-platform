import { Outlet } from 'react-router';
import { LogOut, MessageSquare, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';

export function CustomerLayout() {
  const { user, logout } = useAuth();
  const { isConnected } = useSocket();

  return (
    <div
      data-theme="light"
      className="flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]"
    >
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]">
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <span className="text-sm font-semibold text-[var(--text-primary)]">Support</span>
            {user?.name && (
              <span className="ml-2 hidden text-xs text-[var(--text-muted)] sm:inline">
                {user.name}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2.5 py-1 text-xs text-[var(--text-secondary)]"
            title={isConnected ? 'Live updates connected' : 'Reconnecting live updates'}
          >
            {isConnected ? (
              <Wifi className="h-3.5 w-3.5 text-[var(--status-success-fg)]" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[var(--status-waiting-fg)]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isConnected ? 'Connected' : 'Reconnecting'}</span>
          </span>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-raised)]"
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
