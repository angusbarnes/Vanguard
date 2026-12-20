import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  SessionReadyPayload,
  ServerToClientEvents,
} from '@vanguard/shared';

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface RealtimeState {
  status: ConnectionStatus;
  session: SessionReadyPayload | null;
}

/**
 * Opens the Socket.IO connection for the logged-in player and tracks its
 * status. The server authenticates the connection from the session cookie.
 * Sockets carry notifications and state changes, never authoritative decisions.
 */
export function useRealtime(enabled: boolean, onUnauthenticated?: () => void): RealtimeState {
  const [state, setState] = useState<RealtimeState>({ status: 'connecting', session: null });
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated;
  });

  useEffect(() => {
    if (!enabled) return;
    const socket: RealtimeSocket = io({ path: '/socket.io', withCredentials: true });

    socket.on('session.ready', (session) => setState({ status: 'connected', session }));
    socket.on('disconnect', () => setState((s) => ({ ...s, status: 'disconnected' })));
    socket.on('connect_error', (error) => {
      setState((s) => ({ ...s, status: 'disconnected' }));
      // The session expired or was revoked: stop retrying and let the app re-check auth.
      if (error.message === 'UNAUTHENTICATED') {
        socket.disconnect();
        onUnauthenticatedRef.current?.();
      }
    });
    socket.io.on('reconnect_attempt', () => setState((s) => ({ ...s, status: 'connecting' })));

    return () => {
      socket.disconnect();
    };
  }, [enabled]);

  return state;
}
