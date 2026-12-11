import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnalyticsPanel } from '../components/admin/AnalyticsPanel';
import { AuditLogPanel } from '../components/admin/AuditLogPanel';
import { KnowledgeModerationPanel } from '../components/admin/KnowledgeModerationPanel';
import { KnowledgeUploadForm } from '../components/admin/KnowledgeUploadForm';
import { useAuth } from '../context/AuthContext';
import { api, type UserRole } from '../services/api';

export function AdminAnalyticsPage() {
  const { token } = useAuth();
  return <AnalyticsPanel token={token} />;
}

export function AdminKnowledgePage() {
  const { token } = useAuth();
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <div>
      <KnowledgeUploadForm token={token} onCreated={() => setReloadKey((k) => k + 1)} />
      <KnowledgeModerationPanel key={reloadKey} token={token} />
    </div>
  );
}

export function AdminAuditPage() {
  const { token } = useAuth();
  return <AuditLogPanel token={token} />;
}

export function AdminUsersPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () => (await api.listAdminUsers(token)).users,
    enabled: Boolean(token),
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: { role?: UserRole; isActive?: boolean } }) =>
      api.updateAdminUser(token, userId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  return (
    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5">
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">Users</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Manage account roles and active status.
        </p>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] p-3 text-sm text-[var(--status-danger-fg)]">
          {error instanceof Error ? error.message : 'Unable to load users'}
        </p>
      )}

      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading users...</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <th className="px-3 py-2.5">Name</th>
                <th className="px-3 py-2.5">Email</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">Availability</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[var(--surface-raised)]/40">
                  <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">{u.name}</td>
                  <td className="px-3 py-2.5 text-[var(--text-secondary)]">{u.email}</td>
                  <td className="px-3 py-2.5">
                    <select
                      aria-label={`Role for ${u.email}`}
                      value={u.role}
                      disabled={updateUserMutation.isPending}
                      onChange={(event) =>
                        updateUserMutation.mutate({
                          userId: u.id,
                          payload: { role: event.target.value as UserRole },
                        })
                      }
                      className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2 py-1 text-xs text-[var(--text-primary)]"
                    >
                      {(['CUSTOMER', 'AGENT', 'ADMIN'] as const).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                    {u.agentAvailability?.status ?? '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={
                        u.isActive
                          ? 'rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-success-fg)]'
                          : 'rounded-full bg-[var(--status-danger-bg)] px-2 py-0.5 text-xs font-medium text-[var(--status-danger-fg)]'
                      }
                    >
                      {u.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      disabled={updateUserMutation.isPending}
                      onClick={() =>
                        updateUserMutation.mutate({
                          userId: u.id,
                          payload: { isActive: !u.isActive },
                        })
                      }
                      className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-raised)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
