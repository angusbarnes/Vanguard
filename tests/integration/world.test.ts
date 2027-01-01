import { count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { tileResourceDeposits, worlds, worldTiles } from '@vanguard/db';
import { generateWorldMap, type WorldMap } from '@vanguard/game-engine';
import type {
  TileDetail,
  WorldChunksResponse,
  WorldOverview,
  WorldSummary,
  WorldTilesResponse,
} from '@vanguard/shared';
import { importWorldMap, WorldExistsError } from '../../apps/server/src/world/import';
import { importWorldFromFile } from '../../apps/server/src/world/bootstrap';
import { createTestApp, sessionCookie, type TestApp } from './helpers/test-app';

let t: TestApp;
let map: WorldMap;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: 'test-world' });
  map = generateWorldMap({ width: 20, height: 12, seed: 42 }, t.ctx.definitions);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

async function playerCookie(username = 'Explorer'): Promise<string> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'secret1' },
  });
  return sessionCookie(res);
}

const importTestWorld = (replace = false) =>
  importWorldMap(t.ctx.db, t.ctx.definitions, {
    key: 'test-world',
    name: 'Test World',
    map,
    replace,
  });

const get = (url: string, cookie?: string) =>
  t.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });

describe('world import', () => {
  it('stores every tile and deposit', async () => {
    const result = await importTestWorld();
    expect(result.tiles).toBe(240);
    expect(result.deposits).toBe(map.deposits.length);

    const [tiles] = await t.ctx.db.select({ n: count() }).from(worldTiles);
    const [deposits] = await t.ctx.db.select({ n: count() }).from(tileResourceDeposits);
    expect(tiles?.n).toBe(240);
    expect(deposits?.n).toBe(map.deposits.length);
  });

  it('refuses to overwrite an existing world unless asked to replace it', async () => {
    await importTestWorld();
    await expect(importTestWorld()).rejects.toBeInstanceOf(WorldExistsError);

    const { worldId } = await importTestWorld(true);
    const all = await t.ctx.db.select().from(worlds);
    expect(all.map((w) => w.id)).toEqual([worldId]);
    const [tiles] = await t.ctx.db.select({ n: count() }).from(worldTiles);
    expect(tiles?.n).toBe(240);
  });

  it('rolls back completely when a map is invalid', async () => {
    const bad: WorldMap = { ...map, terrain: [...map.terrain.slice(0, -1), 'lava'] };
    await expect(
      importWorldMap(t.ctx.db, t.ctx.definitions, { key: 'bad', name: 'Bad', map: bad }),
    ).rejects.toThrow(/unknown terrain "lava"/);
    expect(await t.ctx.db.select().from(worlds)).toEqual([]);
  });

  it('imports the committed Alpha World map file', async () => {
    const result = await importWorldFromFile(t.ctx.db, t.ctx.definitions, { key: 'alpha-world' });
    expect(result?.tiles).toBe(128 * 128);
    const [world] = await t.ctx.db.select().from(worlds).where(eq(worlds.key, 'alpha-world'));
    expect(world?.name).toBe('Alpha World');
    // Second call with onlyIfMissing is a no-op.
    expect(
      await importWorldFromFile(t.ctx.db, t.ctx.definitions, {
        key: 'alpha-world',
        onlyIfMissing: true,
      }),
    ).toBeNull();
  });
});

describe('world API', () => {
  beforeEach(async () => {
    await importTestWorld();
  });

  it('requires a session', async () => {
    expect((await get('/api/world')).statusCode).toBe(401);
    expect((await get('/api/world/tiles')).statusCode).toBe(401);
    expect((await get('/api/world/tiles/0/0')).statusCode).toBe(401);
  });

  it('returns the world summary', async () => {
    const body = (await get('/api/world', await playerCookie())).json<WorldSummary>();
    expect(body).toMatchObject({ key: 'test-world', name: 'Test World', width: 20, height: 12 });
    expect(body.clock).toMatchObject({ speedMultiplier: 1, paused: false });
  });

  it('returns the full map snapshot, matching the imported map', async () => {
    const body = (await get('/api/world/tiles', await playerCookie())).json<WorldTilesResponse>();
    expect(body.bounds).toEqual({ x: 0, y: 0, width: 20, height: 12 });
    expect(body.terrain.map((i) => body.terrainPalette[i])).toEqual(map.terrain);
    const sortedSource = [...map.deposits].sort(
      (a, b) => a.y - b.y || a.x - b.x || a.resourceId.localeCompare(b.resourceId),
    );
    expect(body.deposits).toEqual(sortedSource);
  });

  it('shows two players exactly the same world', async () => {
    const a = await get('/api/world/tiles', await playerCookie('PlayerA'));
    const b = await get('/api/world/tiles', await playerCookie('PlayerB'));
    expect(a.body).toBe(b.body);
  });

  it('supports bounding-box queries, clamped to the world', async () => {
    const cookie = await playerCookie();
    const body = (
      await get('/api/world/tiles?x=15&y=10&width=10&height=10', cookie)
    ).json<WorldTilesResponse>();
    expect(body.bounds).toEqual({ x: 15, y: 10, width: 5, height: 2 });
    expect(body.terrain).toHaveLength(10);
    const expected = [];
    for (let y = 10; y < 12; y++)
      for (let x = 15; x < 20; x++) expected.push(map.terrain[y * 20 + x]);
    expect(body.terrain.map((i) => body.terrainPalette[i])).toEqual(expected);
    expect(body.deposits.every((d) => d.x >= 15 && d.y >= 10)).toBe(true);

    expect((await get('/api/world/tiles?x=50', cookie)).json().error.code).toBe(
      'BOUNDS_OUTSIDE_WORLD',
    );
    expect((await get('/api/world/tiles?width=0', cookie)).statusCode).toBe(400);
  });

  it('sends the same map in chunks, which are smaller at the edge', async () => {
    const cookie = await playerCookie();
    const whole = (await get('/api/world/tiles', cookie)).json<WorldTilesResponse>();
    const { chunks } = (await get('/api/world/chunks?at=0.0', cookie)).json<WorldChunksResponse>();
    expect(chunks).toEqual([whole]); // 20 x 12 is less than one chunk.
    expect((await get('/api/world/chunks?at=1.0', cookie)).json().error.code).toBe(
      'BOUNDS_OUTSIDE_WORLD',
    );
    for (const at of ['', 'x', '0.0,', Array(17).fill('0.0').join()]) {
      expect((await get(`/api/world/chunks?at=${at}`, cookie)).statusCode).toBe(400);
    }
    expect((await get('/api/world/chunks?at=0.0')).statusCode).toBe(401);
  });

  it('sends an overview of the whole map', async () => {
    const body = (await get('/api/world/overview', await playerCookie())).json<WorldOverview>();
    expect(body).toMatchObject({ step: 1, width: 20, height: 12 });
    expect([...body.terrain].map((c) => body.terrainPalette[parseInt(c, 36)])).toEqual(map.terrain);
  });

  it('returns tile details with deposits', async () => {
    const cookie = await playerCookie();
    const deposit = map.deposits[0];
    if (!deposit) throw new Error('test map has no deposits');
    const body = (
      await get(`/api/world/tiles/${deposit.x}/${deposit.y}`, cookie)
    ).json<TileDetail>();
    expect(body.terrainId).toBe(map.terrain[deposit.y * 20 + deposit.x]);
    expect(body.deposits).toContainEqual({
      resourceId: deposit.resourceId,
      abundanceGradeId: deposit.abundanceGradeId,
    });
  });

  it('404s for tiles outside the world and 400s for non-numeric coordinates', async () => {
    const cookie = await playerCookie();
    expect((await get('/api/world/tiles/20/0', cookie)).statusCode).toBe(404);
    expect((await get('/api/world/tiles/-1/0', cookie)).statusCode).toBe(404);
    expect((await get('/api/world/tiles/a/b', cookie)).statusCode).toBe(400);
  });

  it('reports a clear error when no world has been imported', async () => {
    await t.reset();
    const res = await get('/api/world', await playerCookie());
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('WORLD_NOT_AVAILABLE');
  });
});
