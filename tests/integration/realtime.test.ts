import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { AreaUpdate, SessionReadyPayload } from '@vanguard/shared';
import {
  loadAbsences,
  markEveryoneAbsent,
  setPresence,
} from '../../apps/server/src/realtime/presence';
import { readWorld } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
} from './helpers/game';
import { createTestApp, sessionCookie, type TestApp } from './helpers/test-app';

let t: TestApp;
let baseUrl: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY }, { paidProducers: true });
  await t.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = t.app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

function open(cookie?: string): Socket {
  const socket = connect(baseUrl, {
    transports: ['websocket'],
    extraHeaders: cookie ? { cookie } : {},
    reconnection: false,
  });
  sockets.push(socket);
  return socket;
}

async function registerAndGetCookie(username: string): Promise<string> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'secret1' },
  });
  return sessionCookie(res);
}

describe('realtime connection', () => {
  it('authenticates with the session cookie and sends session.ready', async () => {
    const cookie = await registerAndGetCookie('Sockets');
    const socket = open(cookie);
    const payload = await new Promise<SessionReadyPayload>((resolve, reject) => {
      socket.once('session.ready', resolve);
      socket.once('connect_error', reject);
    });
    expect(payload.player.username).toBe('Sockets');
    expect(payload.clock).toBeNull(); // No world imported in this test.
  });

  it('refuses connections without a session', async () => {
    const socket = open();
    const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
    expect(error.message).toBe('UNAUTHENTICATED');
  });

  it('disconnects the socket when its session logs out', async () => {
    const cookie = await registerAndGetCookie('Leaver');
    const socket = open(cookie);
    await new Promise((resolve) => socket.once('session.ready', resolve));

    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));
    await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(await disconnected).toBe('io server disconnect');
  });
});

it('knows who is away: nobody with an open connection', async () => {
  const worldId = await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  const absent = () => readWorld(t.ctx, () => loadAbsences(t.ctx.db, worldId));
  const away = async () => (await absent()).get(alice.id);
  const connected = async () => {
    const socket = open(alice.cookie);
    await new Promise((resolve) => socket.once('session.ready', resolve));
    return socket;
  };
  await setPresence(t.ctx, worldId, alice.id, false);
  const [tab, other] = [await connected(), await connected()];
  await vi.waitFor(async () => expect(await away()).toBeUndefined());

  t.clock.advanceHours(3);
  tab.disconnect();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await away()).toBeUndefined();
  other.disconnect();
  await vi.waitFor(async () => expect(await away()).toBe(t.clock.now().getTime()));

  // A server that starts cannot know since when the others are gone.
  const bob = await addPlayer(t, 'Bob');
  t.clock.advanceHours(1);
  await markEveryoneAbsent(t.ctx, worldId);
  const absences = await absent();
  expect(absences.get(bob.id)).toBe(t.clock.now().getTime());
  expect(absences.get(alice.id)).toBe(t.clock.now().getTime() - 3_600_000);
});

describe('game events', () => {
  it('tells everyone about buildings, but only the owner about their assets', async () => {
    const worldId = await importGameWorld(t);
    const alice = await addPlayer(t, 'Alice');
    const bob = await addPlayer(t, 'Bob');

    const log: Record<string, string[]> = { alice: [], bob: [] };
    const received = (who: string, socket: Socket) =>
      socket.onAny((event: string) => log[who]?.push(event));
    const [aliceSocket, bobSocket] = [open(alice.cookie), open(bob.cookie)];
    received('alice', aliceSocket);
    received('bob', bobSocket);
    const ready = await Promise.all(
      [aliceSocket, bobSocket].map(
        (s) => new Promise<SessionReadyPayload>((resolve) => s.once('session.ready', resolve)),
      ),
    );
    expect(ready[0]?.clock?.speedMultiplier).toBe(1);

    // A failed command publishes nothing.
    expect((await alice.build(mineAt(5, 5))).statusCode).toBe(409);

    await alice.mustBuild(capitalAt(5, 3));
    await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(2);
    await runWorker(t, worldId);

    const seen = (who: string) => log[who]?.filter((e) => e !== 'session.ready');
    await vi.waitFor(() => expect(seen('alice')).toContain('player.notification'));
    // Bob has not asked for the map yet.
    expect(seen('bob')).toEqual([]);
    const told = new Promise<AreaUpdate>((resolve) => bobSocket.once('area.changed', resolve));
    bobSocket.emit('area.watch', {
      chunks: [{ x: -1, y: 0 }],
      far: false,
      follow: [],
      fresh: true,
    });
    bobSocket.emit('area.watch', { chunks: [{ x: 0, y: 0 }], far: false, follow: [], fresh: true });
    const { buildings, territory } = await told;
    expect(territory).toMatchObject({ all: true, owners: [{ name: 'Alice' }] });
    expect(buildings.map((b) => [b.buildingType, b.status]).sort()).toEqual([
      ['capital', 'active'],
      ['mine', 'active'],
    ]);
    expect(seen('alice')).toContain('player.assets.changed');
    expect(seen('alice')).toContain('player.notification');
  });
});
