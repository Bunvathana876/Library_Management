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

const SESSION_KEY = 'library_auth_session';
const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return { accessToken: parsed.accessToken, expiresAt: parsed.expiresAt };
    }
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage parse/access errors
  }
  return null;
}

function saveStoredSession(session: StoredSession | null): void {
  try {
    if (session) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StoredSession | null>(() => loadStoredSession());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isRestoring, setIsRestoring] = useState(session !== null);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [signInMode, setSignInMode] = useState<AuthMode>('login');
  const sessionRef = useRef<StoredSession | null>(session);
  const activeRequest = useRef<AbortController | null>(null);

  const clearSession = useCallback(() => {
    activeRequest.current?.abort();
    setIsRestoring(false);
    setSessionUnavailable(false);
    saveStoredSession(null);
    sessionRef.current = null;
    setSession(null);
    setUser(null);
  }, []);

  configureHttpClient({
    getToken: () => {
      const current = sessionRef.current;
      if (!user || session !== current || !current || current.expiresAt <= Date.now()) {
        return null;
      }
      return current.accessToken;
    },
    onUnauthorized: () => {
      clearSession();
    },
  });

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

  const retrySession = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    try {
      return await verify(current, beginRequest());
    } catch {
      // verify updated the session state or was superseded.
    }
  }, [beginRequest, verify]);

  useEffect(() => {
    void retrySession();
    return () => activeRequest.current?.abort();
  }, [retrySession]);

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

  // Expire the session without re-rendering every auth consumer each second.
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => {
      if (sessionRef.current === session) clearSession();
    }, Math.max(0, session.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [session, clearSession]);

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
    saveStoredSession(nextSession);
    setUser(null);
    setSession(nextSession);

    return verify(nextSession, controller);
  }, [beginRequest, verify, user]);

  const logout = useCallback(() => {
    clearSession();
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
