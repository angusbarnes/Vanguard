import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { AreaUpdate, PublicBuilding } from '@vanguard/shared';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { importWorldMap } from '../../apps/server/src/world/import';
import { TEST_DATABASE_URL } from './helpers/database-url';
import { addPlayer, GAME_WORLD_KEY } from './helpers/game';
import { createTestApp } from './helpers/test-app';

/**
 * A server that is killed has told nobody of anything that is then lost
 * (spec 4.4): it only speaks of what the database has.
 */

const SIZE = 40;
let server: ChildProcess | null = null;
let socket: Socket | null = null;
afterEach(() => {
  socket?.disconnect();
  server?.kill('SIGKILL');
});

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

async function start(port: number): Promise<void> {
  server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/bootstrap/server.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DATABASE_URL: TEST_DATABASE_URL,
      API_HOST: '127.0.0.1',
      API_PORT: String(port),
      WORLD_KEY: GAME_WORLD_KEY,
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 150; i++) {
    const up = await fetch(`http://127.0.0.1:${port}/api/auth/me`).catch(() => null);
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('The server did not start');
}

it('loses nothing that players were told, however suddenly it dies', async () => {
  const t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
  await t.reset();
  const terrain = new Array<string>(SIZE * SIZE).fill('grassland');
  await importWorldMap(t.ctx.db, t.ctx.definitions, {
    key: GAME_WORLD_KEY,
    name: 'Mortal',
    map: { width: SIZE, height: SIZE, terrain, deposits: [] },
    // The other process goes by the real time.
    startedAt: new Date(),
  });
  t.ctx.memory.forget();
  const alice = await addPlayer(t, 'Alice');
  const bob = await addPlayer(t, 'Bob');
  await t.close();

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  await start(port);
  /** The latest name of Alice's warehouse that Bob was told, and that Alice had an answer to. */
  let told = -1;
  let answered = -1;
  socket = connect(url, { transports: ['websocket'], extraHeaders: { cookie: bob.cookie } });
  socket.on('area.changed', (update: AreaUpdate) =>
    update.buildings.forEach((b) => (told = Math.max(told, Number(b.name ?? -1)))),
  );
  await new Promise((resolve) => socket!.once('session.ready', resolve));
  const chunks = [0, 1].flatMap((x) => [0, 1].map((y) => ({ x, y })));
  socket.emit('area.watch', { chunks, far: false, follow: [], fresh: true });

  const post = async (path: string, body: object) => {
    const res = await fetch(url + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: alice.cookie },
      body: JSON.stringify(body),
    });
    return res.ok ? ((await res.json()) as { building: PublicBuilding }) : null;
  };
  const first = await post('/api/buildings', { buildingType: 'warehouse', x: 5, y: 5 });
  const { id } = first!.building;
  // She gives one order after the other, so it dies in the middle of something.
  const orders = (async () => {
    for (let n = 0; ; n++) {
      if (await post(`/api/buildings/${id}/name`, { name: String(n) })) answered = n;
    }
  })().catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(Math.min(told, answered)).toBeGreaterThan(3);
  server!.kill('SIGKILL');
  await once(server!, 'exit');
  await orders;

  await start(port);
  const res = await fetch(`${url}/api/world/buildings`, { headers: { cookie: bob.cookie } });
  const { buildings } = (await res.json()) as { buildings: PublicBuilding[] };
  const stored = Number(buildings.find((b) => b.id === id)?.name);
  expect(stored).toBeGreaterThanOrEqual(Math.max(told, answered));
  server!.kill('SIGKILL');
  await once(server!, 'exit');

  const after = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
  expect(await verifyLedger(after.ctx.db)).toEqual([]);
  await after.reset();
  await after.close();
}, 90_000);
