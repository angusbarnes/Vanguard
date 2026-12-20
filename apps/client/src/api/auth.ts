import type { AuthResponse, CurrentPlayer, LoginRequest, RegisterRequest } from '@vanguard/shared';
import { ApiRequestError, apiRequest } from './http';

export async function register(input: RegisterRequest): Promise<CurrentPlayer> {
  return (await apiRequest<AuthResponse>('POST', '/api/auth/register', input)).player;
}

export async function login(input: LoginRequest): Promise<CurrentPlayer> {
  return (await apiRequest<AuthResponse>('POST', '/api/auth/login', input)).player;
}

export async function logout(): Promise<void> {
  await apiRequest<void>('POST', '/api/auth/logout');
}

/** Returns the logged-in player, or null if there is no valid session. */
export async function fetchCurrentPlayer(): Promise<CurrentPlayer | null> {
  try {
    return (await apiRequest<AuthResponse>('GET', '/api/auth/me')).player;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) return null;
    throw error;
  }
}
