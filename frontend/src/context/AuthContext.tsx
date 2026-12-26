import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { authApi } from '@/api/authApi';
import { configureHttpClient } from '@/api/httpClient';
import { ApiError } from '@/utils/errors';
import type { AuthUser } from '@/types/api';
import { hasRole, isAdmin as checkAdmin, isStaff as checkStaff } from '@/utils/roles';

interface StoredSession {
  accessToken: string;
  expiresAt: number;
}

export type AuthMode = 'login' | 'register' | 'forgot';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isRestoring: boolean;
  sessionUnavailable: boolean;
  retrySession: () => Promise<AuthUser | undefined>;
  isStaff: boolean;
  isAdmin: boolean;
  isMember: boolean;
  signInModalOpen: boolean;
  signInMode: AuthMode;
  openSignInModal: () => void;
  openRegisterModal: () => void;
  closeSignInModal: () => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StoredSession | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [signInMode, setSignInMode] = useState<AuthMode>('login');
  const sessionRef = useRef<StoredSession | null>(session);
  const activeRequest = useRef<AbortController | null>(null);
  const refreshPromise = useRef<Promise<AuthUser> | null>(null);

  const clearSession = useCallback(() => {
    activeRequest.current?.abort();
    setIsRestoring(false);
    setSessionUnavailable(false);
    sessionRef.current = null;
    setSession(null);
    setUser(null);
  }, []);

  const verify = useCallback(async (current: StoredSession, controller: AbortController) => {
    setIsRestoring(true);
    setSessionUnavailable(false);
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const me = await authApi.getMe(current.accessToken, signal);
      controller.signal.throwIfAborted();
      if (current.expiresAt <= Date.now()) throw new ApiError(401, 'Session expired.');
      setUser(me);
      setSignInModalOpen(false);
      return me;
    } catch (error) {
      controller.signal.throwIfAborted();
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearSession();
      } else {
        setUser(null);
        setSessionUnavailable(true);
        setSignInModalOpen(false);
      }
      throw error;
    } finally {
      if (!controller.signal.aborted) setIsRestoring(false);
    }
  }, [clearSession]);

  const beginRequest = useCallback(() => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    return controller;
  }, []);

  const refreshSession = useCallback((): Promise<AuthUser> => {
    if (refreshPromise.current) return refreshPromise.current;
    const controller = beginRequest();
    const request = (async () => {
      try {
        const response = await authApi.refresh(controller.signal);
        controller.signal.throwIfAborted();
        const nextSession = {
          accessToken: response.accessToken,
          expiresAt: Date.now() + response.expiresInSeconds * 1000,
        };
        sessionRef.current = nextSession;
        setSession(nextSession);
        return await verify(nextSession, controller);
      } catch (error) {
        controller.signal.throwIfAborted();
        if (error instanceof ApiError && error.status === 401) clearSession();
        else {
          setUser(null);
          setSessionUnavailable(true);
          setIsRestoring(false);
        }
        throw error;
      }
    })();
    refreshPromise.current = request;
    void request.finally(() => {
      if (refreshPromise.current === request) refreshPromise.current = null;
    }).catch(() => {});
    return request;
  }, [beginRequest, clearSession, verify]);

  const retrySession = useCallback(async () => {
    try {
      return await refreshSession();
    } catch {
      // The session is unavailable, expired, or this request was superseded.
    }
  }, [refreshSession]);

  useEffect(() => {
    try { localStorage.removeItem('library_auth_session'); } catch { /* storage may be disabled */ }
    void retrySession();
    return () => {
      activeRequest.current?.abort();
      refreshPromise.current = null;
    };
  }, [retrySession]);

  useEffect(() => {
    configureHttpClient({
      getToken: () => user ? sessionRef.current?.accessToken ?? null : null,
      onUnauthorized: async failedToken => {
        if (sessionRef.current?.accessToken !== failedToken) return null;
        try {
          await refreshSession();
          return sessionRef.current?.accessToken ?? null;
        } catch {
          return null;
        }
      },
    });
    return () => configureHttpClient({ getToken: () => null, onUnauthorized: () => {} });
  }, [refreshSession, user]);

  // Public-site links open the existing account dialog after session restoration.
  useEffect(() => {
    if (isRestoring || sessionUnavailable) return;
    const location = new URL(window.location.href);
    const requested = location.searchParams.get('auth');
    if (requested !== 'login' && requested !== 'register' && requested !== 'forgot') return;
    location.searchParams.delete('auth');
    window.history.replaceState(window.history.state, '', location);
    if (!user) {
      setSignInMode(requested);
      setSignInModalOpen(true);
    }
  }, [isRestoring, sessionUnavailable, user]);

  // Refresh before expiry; a sleeping tab also refreshes on its next 401.
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => {
      if (sessionRef.current === session) void refreshSession().catch(() => {});
    }, Math.max(0, session.expiresAt - Date.now() - 60_000));
    return () => window.clearTimeout(timer);
  }, [session, refreshSession]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const controller = beginRequest();
    // A sign-in attempt can supersede an unfinished restore. Keep its retry available
    // if the new credentials are rejected before another session is issued.
    if (sessionRef.current && !user) {
      setIsRestoring(false);
      setSessionUnavailable(true);
    }
    const tokenRes = await authApi.login({ email: email.trim(), password }, controller.signal);
    controller.signal.throwIfAborted();
    const nextSession: StoredSession = {
      accessToken: tokenRes.accessToken,
      expiresAt: Date.now() + tokenRes.expiresInSeconds * 1000,
    };
    sessionRef.current = nextSession;
    setUser(null);
    setSession(nextSession);

    return verify(nextSession, controller);
  }, [beginRequest, verify, user]);

  const logout = useCallback(() => {
    clearSession();
    void authApi.logout().catch(() => {});
  }, [clearSession]);

  const openSignInModal = useCallback(() => {
    setSignInMode('login');
    setSignInModalOpen(true);
  }, []);
  const openRegisterModal = useCallback(() => {
    setSignInMode('register');
    setSignInModalOpen(true);
  }, []);
  const closeSignInModal = useCallback(() => setSignInModalOpen(false), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isRestoring,
      sessionUnavailable,
      retrySession,
      isStaff: checkStaff(user?.roles),
      isAdmin: checkAdmin(user?.roles),
      isMember: hasRole(user?.roles, 'MEMBER'),
      signInModalOpen,
      signInMode,
      openSignInModal,
      openRegisterModal,
      closeSignInModal,
      login,
      logout,
    }),
    [
      user,
      isRestoring,
      sessionUnavailable,
      retrySession,
      signInModalOpen,
      signInMode,
      openSignInModal,
      openRegisterModal,
      closeSignInModal,
      login,
      logout,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
