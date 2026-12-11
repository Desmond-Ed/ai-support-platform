import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { RoleGuard } from './components/RoleGuard';
import { AuthProvider, roleHomePath, useAuth } from './context/AuthContext';
import { SocketProvider, useSocket } from './context/SocketContext';
import { AdminLayout } from './layouts/AdminLayout';
import { AgentLayout } from './layouts/AgentLayout';
import { CustomerLayout } from './layouts/CustomerLayout';
import {
  AdminAnalyticsPage,
  AdminAuditPage,
  AdminKnowledgePage,
  AdminUsersPage,
} from './pages/AdminPages';
import { AgentInboxPage } from './pages/AgentInboxPage';
import { CustomerChatPage } from './pages/CustomerChatPage';
import { LoginPage } from './pages/LoginPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function HomeRedirect() {
  const { isAuthenticated, isRestoringSession, role } = useAuth();
  if (isRestoringSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--surface-canvas)] text-sm text-[var(--text-muted)]">
        Restoring session...
      </div>
    );
  }
  return <Navigate to={isAuthenticated && role ? roleHomePath(role) : '/login'} replace />;
}

function AppShell() {
  const { isAuthenticated, isRestoringSession, role } = useAuth();
  const { isConnected } = useSocket();

  return (
    <div
      data-testid="app-shell"
      data-authenticated={isAuthenticated ? 'true' : 'false'}
      data-session-ready={isRestoringSession ? 'false' : 'true'}
      data-role={role || 'anonymous'}
      data-socket-connected={isConnected ? 'true' : 'false'}
      className="min-h-screen"
    >
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />

        <Route
          element={
            <RoleGuard allowedRoles={['CUSTOMER']}>
              <CustomerLayout />
            </RoleGuard>
          }
        >
          <Route path="/chat" element={<CustomerChatPage />} />
          <Route path="/chat/:conversationId" element={<CustomerChatPage />} />
        </Route>

        <Route
          element={
            <RoleGuard allowedRoles={['AGENT', 'ADMIN']}>
              <AgentLayout />
            </RoleGuard>
          }
        >
          <Route path="/inbox" element={<AgentInboxPage />} />
          <Route path="/inbox/:ticketId" element={<AgentInboxPage />} />
        </Route>

        <Route
          element={
            <RoleGuard allowedRoles={['ADMIN']}>
              <AdminLayout />
            </RoleGuard>
          }
        >
          <Route path="/admin/analytics" element={<AdminAnalyticsPage />} />
          <Route path="/admin/knowledge" element={<AdminKnowledgePage />} />
          <Route path="/admin/audit" element={<AdminAuditPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <SocketProvider>
            <AppShell />
          </SocketProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
