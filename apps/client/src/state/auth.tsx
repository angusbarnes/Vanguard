import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CurrentPlayer, LoginRequest, RegisterRequest } from '@vanguard/shared';
import * as authApi from '../api/auth';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'error';

interface AuthState {
  status: AuthStatus;
  player: CurrentPlayer | null;
  login: (input: LoginRequest) => Promise<void>;
  register: (input: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Holds the current player. On start-up it asks the server who is logged in
 * (the session cookie is httpOnly, so the client cannot read it directly).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [player, setPlayer] = useState<CurrentPlayer | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    authApi
      .fetchCurrentPlayer()
      .then((current) => {
        if (cancelled) return;
        setPlayer(current);
        setStatus(current ? 'authenticated' : 'anonymous');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const login = useCallback(async (input: LoginRequest) => {
    setPlayer(await authApi.login(input));
    setStatus('authenticated');
  }, []);

  const register = useCallback(async (input: RegisterRequest) => {
    setPlayer(await authApi.register(input));
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setPlayer(null);
    setStatus('anonymous');
  }, []);

  const retry = useCallback(() => {
    setStatus('loading');
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(
    () => ({ status, player, login, register, logout, retry }),
    [status, player, login, register, logout, retry],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
