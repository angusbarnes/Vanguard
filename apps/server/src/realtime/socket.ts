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
import type { DatabaseConnection } from '@vanguard/db';
import { getClockState } from '../clock/service';
import { findWorldByKey } from '../world/service';
import { markEveryoneAbsent, setPresence } from './presence';
import { REALTIME_CHANNEL, type RealtimeMessage } from './publish';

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
export async function attachRealtime(
  app: FastifyInstance,
  ctx: AppContext,
  listen: DatabaseConnection['listen'],
): Promise<RealtimeServer> {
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

  // One change after another, each looking at who is connected when its turn
  // comes. Reloading the page can therefore not leave a player marked as away.
  let presence = Promise.resolve();
  const updatePresence = (playerId: string) => {
    presence = presence
      .then(async () => {
        const world = await findWorldByKey(ctx.db, ctx.config.WORLD_KEY);
        const connected = io.sockets.adapter.rooms.has(socketRooms.player(playerId));
        if (world) await setPresence(ctx, world.id, playerId, connected);
      })
      .catch((error: unknown) => app.log.error({ err: error, playerId }, 'Presence update failed'));
  };
  // Nobody can be connected yet. Whoever still plays will be back in seconds.
  const hosted = await findWorldByKey(ctx.db, ctx.config.WORLD_KEY);
  if (hosted) await markEveryoneAbsent(ctx, hosted.id);

  io.on('connection', (socket) => {
    const { player, sessionId } = socket.data.auth;
    socket.on('disconnect', () => updatePresence(player.id));
    app.log.debug({ playerId: player.id, socketId: socket.id }, 'Socket connected');

    const greet = async () => {
      await socket.join([socketRooms.player(player.id), sessionRoom(sessionId)]);
      updatePresence(player.id);
      const world = await findWorldByKey(ctx.db, ctx.config.WORLD_KEY);
      if (world) await socket.join(socketRooms.world(world.id));
      socket.emit('session.ready', {
        player,
        clock: world ? await getClockState(ctx, world.id) : null,
      });
    };
    greet().catch((error: unknown) => {
      app.log.error({ err: error }, 'Socket setup failed');
      socket.disconnect(true);
    });
  });

  // Game events arrive from this and other processes through Postgres (see publish.ts).
  const unlisten = await listen(REALTIME_CHANNEL, (json) => {
    const { room, event, payload } = JSON.parse(json) as RealtimeMessage;
    // The publisher's types tie event and payload together; TypeScript cannot follow that here.
    (io.to(room).emit as (event: string, payload: unknown) => boolean)(event, payload);
  });

  // Logging out disconnects that session's sockets immediately.
  ctx.events.on('session.revoked', (sessionId) => {
    io.in(sessionRoom(sessionId)).disconnectSockets(true);
  });

  app.addHook('onClose', async () => {
    await unlisten();
    await io.close();
    await presence;
  });

  return io;
}
