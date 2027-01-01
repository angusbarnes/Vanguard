import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AreaRequest,
  ClientToServerEvents,
  RealtimeEvent,
  ServerToClientEvents,
} from '@vanguard/shared';

type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface RealtimeHandlers {
  /** The session expired or was revoked. */
  onUnauthenticated: () => void;
  /** Called for every server event, including `session.ready` after each (re)connection. */
  onEvent: (event: RealtimeEvent) => void;
}

/**
 * Opens the Socket.IO connection for the logged-in player and tracks its
 * status. The server authenticates the connection from the session cookie.
 * Sockets carry notifications and state changes, never authoritative decisions.
 */
export function useRealtime(handlers: RealtimeHandlers): {
  status: ConnectionStatus;
  /** Does nothing while there is no connection. */
  watchArea: (request: AreaRequest) => void;
} {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const onUnauthenticated = useEffectEvent(handlers.onUnauthenticated);
  const onEvent = useEffectEvent(handlers.onEvent);
  const connection = useRef<RealtimeSocket | null>(null);

  useEffect(() => {
    const socket: RealtimeSocket = io({ path: '/socket.io', withCredentials: true });
    connection.current = socket;

    socket.on('session.ready', () => setStatus('connected'));
    socket.onAny((event: string, payload: unknown) =>
      // Trusted: the server only sends events from the shared, typed map.
      onEvent({ event, payload } as RealtimeEvent),
    );
    socket.on('disconnect', () => setStatus('disconnected'));
    socket.on('connect_error', (error) => {
      setStatus('disconnected');
      // Stop retrying and let the app re-check who is logged in.
      if (error.message === 'UNAUTHENTICATED') {
        socket.disconnect();
        onUnauthenticated();
      }
    });
    socket.io.on('reconnect_attempt', () => setStatus('connecting'));

    return () => {
      socket.disconnect();
    };
  }, []);

  const watchArea = useCallback((request: AreaRequest) => {
    if (connection.current?.connected) connection.current.emit('area.watch', request);
  }, []);
  return { status, watchArea };
}
