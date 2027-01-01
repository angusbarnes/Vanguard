import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import {
  SESSION_COOKIE_NAME,
  areaRequestSchema,
  socketRooms,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@vanguard/shared';
import { resolveSession, type AuthenticatedSession } from '../authentication/sessions';
import type { AppContext } from '../context';
import { getClockState } from '../clock/service';
import { findWorldByKey } from '../world/service';
import { AreaFeed } from '../visibility/feed';
import { markEveryoneAbsent, setPresence } from './presence';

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
): Promise<RealtimeServer> {
  const io: RealtimeServer = new Server(app.server, {
    path: '/socket.io',
    serveClient: false,
    // The picture of an area is large, and says the same things over and over.
    perMessageDeflate: { threshold: 1024 },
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

  const feed = new AreaFeed(ctx, (error) =>
    app.log.error({ err: error }, 'Players could not be told what changed'),
  );
  const stopFeed = ctx.live.onChanges((changes) => feed.changed(changes));

  io.on('connection', (socket) => {
    const { player, sessionId } = socket.data.auth;
    socket.on('disconnect', () => updatePresence(player.id));
    app.log.debug({ playerId: player.id, socketId: socket.id }, 'Socket connected');

    const greet = async () => {
      await socket.join([socketRooms.player(player.id), sessionRoom(sessionId)]);
      updatePresence(player.id);
      const world = await findWorldByKey(ctx.db, ctx.config.WORLD_KEY);
      if (world && socket.connected) {
        await socket.join(socketRooms.world(world.id));
        const { watch, leave } = feed.join(world.id, player.id, {
          update: (update) => socket.emit('area.changed', update),
          claimsChanged: () => socket.emit('world.claims.changed', {}),
        });
        socket.on('disconnect', leave);
        socket.on('area.watch', (request) => {
          const parsed = areaRequestSchema.safeParse(request);
          if (!parsed.success) return;
          watch(parsed.data).catch((error: unknown) =>
            app.log.error({ err: error, playerId: player.id }, 'Area could not be shown'),
          );
        });
      }
      socket.emit('session.ready', {
        player,
        clock: world ? await getClockState(ctx, world.id) : null,
        catchingUp: ctx.timers.catchingUp,
      });
    };
    greet().catch((error: unknown) => {
      app.log.error({ err: error }, 'Socket setup failed');
      socket.disconnect(true);
    });
  });

  const unsubscribe = ctx.live.subscribe(({ room, event, payload }) => {
    try {
      // The publisher's types tie event and payload together; TypeScript cannot follow that here.
      (io.to(room).emit as (event: string, payload: unknown) => boolean)(event, payload);
    } catch (error) {
      // What it tells has happened all the same, so the command must not fail.
      app.log.error({ err: error, event }, 'Live event could not be sent');
    }
  });

  // Logging out disconnects that session's sockets immediately.
  ctx.events.on('session.revoked', (sessionId) => {
    io.in(sessionRoom(sessionId)).disconnectSockets(true);
  });

  app.addHook('onClose', async () => {
    await io.close();
    await presence;
    unsubscribe();
    stopFeed();
  });

  return io;
}
