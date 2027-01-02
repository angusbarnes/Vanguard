import { eq } from 'drizzle-orm';
import { buildings, worlds } from '@vanguard/db';
import type { LightMyRequestResponse } from 'fastify';
import { transferEntries, type WorldMap } from '@vanguard/game-engine';
import type {
  AssetBalances,
  BankResponse,
  BuildingListResponse,
  ConstructBuildingRequest,
  ConstructBuildingResponse,
  PlayerAssetsResponse,
} from '@vanguard/shared';
import { findPlayerAccountId, getSystemAccountId } from '../../../apps/server/src/assets/accounts';
import { postTransaction } from '../../../apps/server/src/assets/ledger';
import { inTurn } from '../../../apps/server/src/world/queue';
import { processDueTimers } from '../../../apps/server/src/scheduler/processor';
import { importWorldMap } from '../../../apps/server/src/world/import';
import { sessionCookie, type TestApp } from './test-app';

/**
 * A small, hand-made map so tests know exactly where everything is:
 * grassland everywhere, except a row of hills at y=0, a mountain at (0,1),
 * water at (1,1) and forest at (10..12, 10).
 */
export const GAME_MAP: WorldMap = (() => {
  const width = 30;
  const height = 20;
  const terrain = new Array<string>(width * height).fill('grassland');
  for (let x = 0; x < width; x++) terrain[x] = 'hills';
  terrain[width] = 'mountains';
  terrain[width + 1] = 'water';
  for (const x of [10, 11, 12]) terrain[10 * width + x] = 'forest';
  return {
    width,
    height,
    terrain,
    deposits: [
      { x: 2, y: 0, resourceId: 'iron', abundanceGradeId: 'moderate' },
      { x: 3, y: 0, resourceId: 'iron', abundanceGradeId: 'rich' },
      { x: 3, y: 0, resourceId: 'copper', abundanceGradeId: 'moderate' },
      { x: 25, y: 0, resourceId: 'iron', abundanceGradeId: 'moderate' },
      { x: 0, y: 1, resourceId: 'gold', abundanceGradeId: 'moderate' },
      { x: 11, y: 10, resourceId: 'wood', abundanceGradeId: 'moderate' },
    ],
  };
})();

export const GAME_WORLD_KEY = 'game-test';

export interface TestPlayer {
  id: string;
  cookie: string;
  request: (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) => Promise<LightMyRequestResponse>;
  assets: () => Promise<PlayerAssetsResponse>;
  balances: () => Promise<AssetBalances>;
  bank: () => Promise<BankResponse>;
  /** All of the player's coins. */
  coins: () => Promise<number>;
  buildings: () => Promise<BuildingListResponse>;
  build: (request: ConstructBuildingRequest) => Promise<LightMyRequestResponse>;
  /** Builds and expects success. */
  mustBuild: (request: ConstructBuildingRequest) => Promise<ConstructBuildingResponse>;
}

export async function importGameWorld(t: TestApp): Promise<string> {
  const { worldId } = await importWorldMap(t.ctx.db, t.ctx.definitions, {
    key: GAME_WORLD_KEY,
    name: 'Game Test',
    map: GAME_MAP,
    startedAt: t.clock.now(),
  });
  t.ctx.memory.forget();
  return worldId;
}

export async function addPlayer(t: TestApp, username: string): Promise<TestPlayer> {
  const registered = await t.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'secret1' },
  });
  const cookie = sessionCookie(registered);
  const request: TestPlayer['request'] = (method, url, payload) =>
    t.app.inject({ method, url, headers: { cookie }, ...(payload && { payload }) });
  const assets = async () => (await request('GET', '/api/assets')).json<PlayerAssetsResponse>();
  const bank = async () => (await request('GET', '/api/bank')).json<BankResponse>();
  const build: TestPlayer['build'] = (r) => request('POST', '/api/buildings', r);
  return {
    id: registered.json().player.id,
    cookie,
    request,
    assets,
    balances: async () => (await assets()).balances,
    bank,
    coins: async () => (await bank()).accounts.reduce((sum, a) => sum + a.balance, 0),
    buildings: async () => (await request('GET', '/api/buildings')).json(),
    build,
    mustBuild: async (r) => {
      const res = await build(r);
      if (res.statusCode !== 201) throw new Error(`Build failed: ${res.body}`);
      return res.json();
    },
  };
}

/** Gives a player goods from nowhere, as a grant. */
export async function give(t: TestApp, worldId: string, player: TestPlayer, goods: AssetBalances) {
  await player.assets(); // They have their account from then on.
  await inTurn(t.ctx, async (tx) => {
    const account = await findPlayerAccountId(tx, worldId, player.id);
    await postTransaction(tx, {
      worldId,
      type: 'GRANT',
      actorPlayerId: null,
      description: 'For a test',
      gameTime: t.clock.now().getTime(),
      entries: transferEntries(await getSystemAccountId(tx, worldId, 'grants'), account!, goods),
    });
  });
}

/** What the server does every two seconds. */
export const runWorker = (t: TestApp, worldId: string) =>
  processDueTimers(t.ctx, worldId, {
    onFailure: (error) => {
      throw error;
    },
  });

/**
 * No hourly collection from now on, for tests about what piles up or about long
 * times: a command first lets everything happen that is due.
 */
export const stopCollections = (t: TestApp) =>
  t.edit((db) => db.update(worlds).set({ nextCollectionAt: new Date('2100-01-01') }));

/** A finished storage hut that collects from the buildings around it. Returns its id. */
export async function collectorAt(
  t: TestApp,
  player: TestPlayer,
  x: number,
  y: number,
): Promise<string> {
  const { building } = await player.mustBuild({ buildingType: 'storage_hut', x, y });
  await t.edit((db) =>
    db
      .update(buildings)
      .set({
        status: 'active',
        constructionCompletesAt: t.clock.now(),
        lastProductionAt: t.clock.now(),
        autoCollect: true,
      })
      .where(eq(buildings.id, building.id)),
  );
  return building.id;
}

export const mineAt = (x: number, y: number, resourceId = 'iron'): ConstructBuildingRequest => ({
  buildingType: 'mine',
  x,
  y,
  deposit: { x, y, resourceId },
});
export const lumbermillAt = (x: number, y: number): ConstructBuildingRequest => ({
  buildingType: 'lumbermill',
  x,
  y,
  deposit: { x: 11, y: 10, resourceId: 'wood' },
});
export const capitalAt = (x: number, y: number): ConstructBuildingRequest => ({
  buildingType: 'capital',
  x,
  y,
});
