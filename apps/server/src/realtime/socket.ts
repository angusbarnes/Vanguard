import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import {
  SESSION_COOKIE_NAME,
  socketRooms,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@vanguard/shared';
import { resolveSession, type AuthenticatedSession } from '../authentication/sessions';
import type { AppContext } from '../context';

interface SocketData {
  auth: AuthenticatedSession;
}

export type RealtimeServer = Server<ClientToServerEvents, ServerToClientEvents, never, SocketData>;

const sessionRoom = (sessionId: string) => `session:${sessionId}`;

/**
 * Socket.IO server (spec 21). Connections are authenticated with the same
 * session cookie as the REST API, and each socket is placed in server-chosen
 * rooms; clients cannot join rooms themselves.
 */
export function attachRealtime(app: FastifyInstance, ctx: AppContext): RealtimeServer {
  const io: RealtimeServer = new Server(app.server, {
    path: '/socket.io',
    serveClient: false,
  });

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.request.headers.cookie ?? '';
      const token = app.parseCookie(cookieHeader)[SESSION_COOKIE_NAME];
      const auth = token ? await resolveSession(ctx.db, token) : null;
      if (!auth) return next(new Error('UNAUTHENTICATED'));
      socket.data.auth = auth;
      next();
    } catch (error) {
      app.log.error({ err: error }, 'Socket authentication failed');
      next(new Error('INTERNAL_ERROR'));
    }
  });

  io.on('connection', (socket) => {
    const { player, sessionId } = socket.data.auth;
    void socket.join([socketRooms.player(player.id), sessionRoom(sessionId)]);
    app.log.debug({ playerId: player.id, socketId: socket.id }, 'Socket connected');

    socket.emit('session.ready', { player, serverTime: new Date().toISOString() });
  });

  // Logging out disconnects that session's sockets immediately.
  ctx.events.on('session.revoked', (sessionId) => {
    io.in(sessionRoom(sessionId)).disconnectSockets(true);
  });

  app.addHook('onClose', async () => {
    await io.close();
  });

  return io;
}
