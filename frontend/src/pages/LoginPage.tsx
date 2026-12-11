import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Lock, MessageSquare } from 'lucide-react';
import { roleHomePath, useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { isAuthenticated, isRestoringSession, role, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  if (isAuthenticated && role) {
    return <Navigate to={roleHomePath(role)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRestoringSession || isLoggingIn) return;
    setError('');
    setIsLoggingIn(true);

    try {
      const user = await login(email, password);
      setPassword('');
      navigate(roleHomePath(user.role), { replace: true });
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in');
    } finally {
      setIsLoggingIn(false);
    }
  }

  return (
    <div
      data-theme="light"
      className="flex min-h-screen items-center justify-center bg-[var(--surface-canvas)] px-4 py-12 text-[var(--text-primary)]"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]">
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              AI Support Platform
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              Sign in to your workspace
            </h1>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-[var(--status-danger-fg)]/20 bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--status-danger-fg)]"
          >
            {error}
          </div>
        )}

        <form className="space-y-4" onSubmit={handleSubmit}>
          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              Email
            </label>
            <input
              id="login-email"
              aria-label="Email"
              type="email"
              autoComplete="email"
              required
              disabled={isRestoringSession || isLoggingIn}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              Password
            </label>
            <input
              id="login-password"
              aria-label="Password"
              type="password"
              autoComplete="current-password"
              required
              disabled={isRestoringSession || isLoggingIn}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={isRestoringSession || isLoggingIn}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {isRestoringSession ? 'Checking session...' : isLoggingIn ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
