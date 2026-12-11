import { NavLink, Outlet } from 'react-router';
import { BarChart3, BookOpen, FileText, Inbox, LogOut, Shield, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cn } from '../utils/cn';

const ADMIN_NAV = [
  { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/admin/knowledge', label: 'Knowledge', icon: BookOpen },
  { to: '/admin/audit', label: 'Audit log', icon: FileText },
  { to: '/admin/users', label: 'Users', icon: Users },
] as const;

export function AdminLayout() {
  const { user, logout } = useAuth();

  return (
    <div
      data-theme="dark"
      className="flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]"
    >
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 lg:px-6">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Shield className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            Admin Console
          </div>

          <nav aria-label="Admin sections" className="flex items-center gap-1">
            {ADMIN_NAV.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition',
                    isActive
                      ? 'bg-[var(--surface-raised)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)]/60 hover:text-[var(--text-primary)]',
                  )
                }
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <NavLink
            to="/inbox"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
          >
            <Inbox className="h-3.5 w-3.5" aria-hidden="true" />
            Agent Inbox
          </NavLink>
          {user?.name && (
            <span className="hidden text-xs text-[var(--text-secondary)] md:inline">{user.name}</span>
          )}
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

      <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-6">
        <Outlet />
      </div>
    </div>
  );
}
