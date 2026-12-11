/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, configureAuthHandlers, type AuthUser, type UserRole } from '../services/api';

type AuthContextValue = {
  token: string;
  user: AuthUser | null;
  role: UserRole | '';
  userId: string;
  isRestoringSession: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  handleSessionExpired: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function roleHomePath(role: UserRole | string): string {
  if (role === 'ADMIN') return '/admin/analytics';
  if (role === 'AGENT') return '/inbox';
  return '/chat';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Access token lives in React memory only (zero localStorage/sessionStorage).
  const [token, setToken] = useState('');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const sessionVersionRef = useRef(0);

  const clearLocalSession = useCallback(() => {
    setToken('');
    setUser(null);
    setIsRestoringSession(false);
  }, []);

  const handleSessionExpired = useCallback(() => {
    sessionVersionRef.current += 1;
    clearLocalSession();
  }, [clearLocalSession]);

  useEffect(() => {
    configureAuthHandlers({
      onTokenRefreshed: (nextToken) => {
        setToken(nextToken);
      },
      onSessionExpired: handleSessionExpired,
    });
    return () => configureAuthHandlers(null);
  }, [handleSessionExpired]);

  useEffect(() => {
    let active = true;
    const versionAtStart = sessionVersionRef.current;

    api
      .restoreSession()
      .then((session) => {
        if (!active || sessionVersionRef.current !== versionAtStart) return;
        if (session) {
          setToken(session.accessToken);
          setUser(session.user);
        }
      })
      .catch(() => {
        // Anonymous visitors or expired cookies remain signed out cleanly.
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

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const response = await api.login(email.trim(), password);
    sessionVersionRef.current += 1;
    setToken(response.accessToken);
    setUser(response.user);
    setIsRestoringSession(false);
    return response.user;
  }, []);

  const logout = useCallback(async () => {
    sessionVersionRef.current += 1;
    try {
      await api.logout();
    } catch {
      // Still clear local session so network errors cannot trap the user.
    }
    clearLocalSession();
  }, [clearLocalSession]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        role: user?.role ?? '',
        userId: user?.id ?? '',
        isRestoringSession,
        isAuthenticated: Boolean(token && user),
        login,
        logout,
        handleSessionExpired,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
