import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { roleHomePath, useAuth } from '../context/AuthContext';
import type { UserRole } from '../services/api';

type RoleGuardProps = {
  allowedRoles: UserRole[];
  children: ReactNode;
};

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const { isAuthenticated, isRestoringSession, role } = useAuth();

  if (isRestoringSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--surface-canvas)] text-sm text-[var(--text-muted)]">
        Restoring session...
      </div>
    );
  }

  if (!isAuthenticated || !role) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(role)) {
    return <Navigate to={roleHomePath(role)} replace />;
  }

  return <>{children}</>;
}
