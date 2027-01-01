import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildings, playerResearch, players } from '@vanguard/db';
import { instanceTransferEntries, transferEntries } from '@vanguard/game-engine';
import type { Army, Convoy, IntelligenceResponse, OwnedBuilding } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { createUniqueAsset, postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as publish from '../../apps/server/src/realtime/publish';
import { inTurn } from '../../apps/server/src/world/queue';
import { armiesFor } from './helpers/area';
import {
  addPlayer,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Buildings that act on what is around them (spec 7.6, 7.7, 8.11, 8.12, 12.7, 14.13). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const player of [alice, bob]) {
    await player.balances();
    await adjust(player, { wood: 20_000, iron: 20_000, copper: 20_000, gold: 5000 });
    for (const researchId of t.ctx.definitions.research.keys()) {
      await t.edit((db) =>
        db.insert(playerResearch).values({
          worldId,
          playerId: player.id,
          researchId,
          status: 'completed',
          completedAt: t.clock.now(),
          startedAt: t.clock.now(),
          countedFrom: t.clock.now(),
        }),
      );
    }
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

async function adjust(player: TestPlayer, assets: Record<string, number>) {
  const res = await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: player.id,
    assets,
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
}
/** Builds something that is finished at once. */
async function place(player: TestPlayer, buildingType: string, x: number, y: number) {
  const { building } = await player.mustBuild({ buildingType, x, y });
  const now = t.clock.now();
  await t.edit((db) =>
    db
      .update(buildings)
      .set({
        status: 'active',
        constructionStartedAt: now,
        constructionCompletesAt: now,
        lastProductionAt: now,
      })
      .where(eq(buildings.id, building.id)),
  );
  return building.id;
}
/** Game time in steps, as it passes when the worker is there. */
async function pass(hours: number, step = 1) {
  for (let i = 0; i < hours / step; i++) {
    t.clock.advanceHours(step);
    await runWorker(t, worldId);
  }
}
const find = async (player: TestPlayer, id: string): Promise<OwnedBuilding> =>
  (await player.buildings()).buildings.find((b) => b.id === id)!;
const post = (player: TestPlayer, id: string, what: string, payload: object = {}) =>
  player.request('POST', `/api/buildings/${id}/${what}`, payload);
const error = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
const damage = (id: string) =>
  t.edit((db) =>
    db.update(buildings).set({ health: 1, damagedAt: t.clock.now() }).where(eq(buildings.id, id)),
  );

/** Puts things into a building from nowhere. */
async function fill(player: TestPlayer, id: string, assets: Record<string, number>, trophies = 0) {
  const { inventoryAccountId } = await find(player, id);
  return inTurn(t.ctx, async (tx) => {
    const source = await getSystemAccountId(tx, worldId, 'admin');
    const ids: string[] = [];
    for (let i = 0; i < trophies; i++)
      ids.push(await createUniqueAsset(tx, 'victory_medal', source));
    await postTransaction(tx, {
      worldId,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: null,
      description: 'setup',
      gameTime: t.clock.now().getTime(),
      entries: [
        ...transferEntries(source, inventoryAccountId, assets),
        ...ids.flatMap((i) =>
          instanceTransferEntries(source, inventoryAccountId, 'victory_medal', i),
        ),
      ],
    });
    return ids;
  });
}
async function deploy(player: TestPlayer, from: string, units: Record<string, number>) {
  const res = await player.request('POST', '/api/armies', {
    from: { type: 'building', id: from },
    units,
  });
  if (res.statusCode !== 201) throw new Error(`No army: ${res.body}`);
  return res.json().army as Army;
}
const order = async (player: TestPlayer, army: Army, name: string, payload: object) => {
  const res = await player.request('POST', `/api/armies/${army.id}/${name}`, payload);
  if (res.statusCode !== 200) throw new Error(`Refused: ${res.body}`);
};

describe('an apiary', () => {
  it('helps the farms around it for as long as it is whole', async () => {
    const farm = await place(alice, 'farm', 10, 5);
    const lonely = await place(alice, 'farm', 20, 5);
    const apiary = await place(alice, 'apiary', 11, 5);
    const potatoes = async (id: string) => (await find(alice, id)).contents.potatoes ?? 0;
    expect((await find(alice, farm)).production?.ratePerHour).toBe(25);
    expect((await find(alice, farm)).boosts).toMatchObject([
      { stat: 'production', percent: 25, sourceId: apiary, sourceType: 'apiary' },
    ]);
    await pass(4);
    expect([await potatoes(farm), await potatoes(lonely)]).toEqual([100, 80]);
    expect((await find(alice, apiary)).contents).toEqual({ honey: 20 });

    // Two hours without it, and what came before is not forgotten when it is repaired.
    await damage(apiary);
    await pass(2);
    expect((await find(alice, farm)).boosts).toEqual([]);
    expect((await post(alice, apiary, 'repair')).statusCode).toBe(200);
    await pass(1, 1 / 3); // Repairs take twenty minutes.
    await pass(1);
    expect(await potatoes(farm)).toBeGreaterThanOrEqual(100 + 47 + 41);
    expect(await potatoes(farm)).toBeLessThanOrEqual(100 + 47 + 42);
    expect(await potatoes(lonely)).toBe(160);
  });
});

describe('a power station', () => {
  it('makes factories faster while there is fuel', async () => {
    const notify = vi.spyOn(publish, 'publishToPlayer');
    const factory = await place(alice, 'factory', 10, 5);
    const station = await place(alice, 'power_station', 12, 5);
    await adjust(alice, { fuel: 5 });
    const hours = async () => {
      const res = await post(alice, factory, 'jobs', { recipeId: 'ammunition', quantity: 6 });
      expect(res.statusCode).toBe(201);
      const { startedAt, completesAt } = res.json().buildings[0].job;
      return (Date.parse(completesAt) - Date.parse(startedAt)) / 60_000;
    };
    expect(await hours()).toBe(30); // It has not been fired up yet.
    await pass(1);
    expect((await alice.balances()).fuel).toBe(3);
    expect((await find(alice, station)).supplied).not.toBeNull();
    expect(await hours()).toBe(20);
    await pass(2);
    expect((await alice.balances()).fuel).toBe(1); // Not enough for another hour.
    expect(await hours()).toBe(30);
    expect(JSON.stringify(notify.mock.calls.map(([, , , p]) => p))).toContain('no fuel is left');
  });
});

describe('a museum', () => {
  it('earns coins for trophies, and nothing for the time before they came', async () => {
    await place(alice, 'capital', 10, 5);
    const museum = await place(alice, 'museum', 12, 5);
    await pass(24);
    expect(await alice.coins()).toBe(0);
    expect(error(await alice.build({ buildingType: 'museum', x: 20, y: 5 }))).toBe('LIMIT_REACHED');
    const depot = await place(alice, 'warehouse', 9, 5);
    const trophyIds = await fill(alice, depot, {}, 3);
    expect((await post(alice, depot, 'stock', { direction: 'out', trophyIds })).statusCode).toBe(
      200,
    );
    const goods = await post(alice, museum, 'stock', { direction: 'in', goods: { iron: 1 } });
    expect(error(goods)).toBe('TROPHIES_ONLY');
    const shown = await post(alice, museum, 'stock', { direction: 'in', trophyIds });
    expect(shown.statusCode).toBe(200);
    expect((await find(alice, museum)).freeSpace).toBe(27);
    expect((await post(alice, museum, 'name', { name: 'The Tate' })).statusCode).toBe(200);
    await pass(24);
    expect(await alice.coins()).toBe(120);
  });

  it('loses its trophies to whoever destroys it', async () => {
    const museum = await place(alice, 'museum', 12, 5);
    await fill(alice, museum, {}, 2);
    const camp = await place(bob, 'outpost', 14, 5);
    await fill(bob, camp, { siege_howitzer: 20, infantry: 50 });
    const army = await deploy(bob, camp, { siege_howitzer: 20, infantry: 50 });
    await order(bob, army, 'attack', { buildingId: museum });
    await pass(10, 0.25);
    expect(await find(alice, museum)).toBeUndefined();
    const trophies = async (p: TestPlayer) => (await p.assets()).uniqueAssets.length;
    expect(await trophies(alice)).toBe(0);
    expect(
      (await bob.assets()).uniqueAssets.filter((a) => a.assetId === 'victory_medal'),
    ).toHaveLength(2);
  });
});

describe('on the road', () => {
  const send = async (goods: Record<string, number>, from: string, to: string) => {
    const res = await alice.request('POST', '/api/convoys', {
      fromBuildingId: from,
      toBuildingId: to,
      goods,
    });
    if (res.statusCode !== 201) throw new Error(`Refused: ${res.body}`);
    return res.json().convoy as Convoy;
  };

  it('convoys pay a toll, which the owner of the customs house collects', async () => {
    const [from, to] = [
      await place(alice, 'warehouse', 2, 10),
      await place(alice, 'warehouse', 20, 10),
    ];
    const customs = await place(bob, 'customs_house', 11, 12);
    await adjust(bob, { iron: -10_000 }); // Room for the toll.
    await fill(alice, from, { iron: 1000 });
    await send({ iron: 1000 }, from, to);
    await pass(4);
    expect((await find(alice, to)).contents).toEqual({ iron: 950 });
    expect((await find(bob, customs)).contents).toEqual({ iron: 50 });
    const collected = await post(bob, customs, 'collect');
    expect(collected.json().collected).toEqual({ iron: 50 });
  });

  it('two railway stations make a line, and a radio tower knows what is on it', async () => {
    const [from, to] = [
      await place(alice, 'warehouse', 2, 10),
      await place(alice, 'warehouse', 20, 10),
    ];
    await fill(alice, from, { iron: 500 });
    const hours = ({ departureAt, arrivalAt }: Convoy) =>
      (Date.parse(arrivalAt) - Date.parse(departureAt)) / 3_600_000;
    // Research for railways makes all of them ten percent faster.
    const slow = await send({ iron: 100 }, from, to);
    expect(hours(slow)).toBeCloseTo(18 / 6.6, 3);
    await place(alice, 'railway_station', 3, 10);
    await place(alice, 'railway_station', 21, 10);
    expect(hours(await send({ iron: 100 }, from, to))).toBeCloseTo(18 / 18.6, 3);

    const look = async (p: TestPlayer): Promise<IntelligenceResponse> =>
      (await p.request('GET', '/api/intelligence')).json();
    expect((await look(bob)).convoys).toEqual({});
    await place(bob, 'radio_tower', 2, 15);
    expect((await look(bob)).convoys[slow.id]).toEqual({ iron: 100 });
    expect((await look(alice)).convoys).toEqual({});
  });
});

describe('at war', () => {
  it('a hospital saves soldiers and a scrapyard collects the rest, all in the ledger', async () => {
    const hers = await place(alice, 'outpost', 5, 10);
    const his = await place(bob, 'outpost', 15, 10);
    const hospital = await place(alice, 'field_hospital', 8, 10);
    const yard = await place(bob, 'scrapyard', 12, 14);
    await fill(alice, hers, { infantry: 60, armoured_car: 10 });
    await fill(bob, his, { machine_gunners: 60, anti_tank: 30 });
    const enemy = await deploy(bob, his, { machine_gunners: 60, anti_tank: 30 });
    const army = await deploy(alice, hers, { infantry: 60, armoured_car: 10 });
    await order(alice, army, 'pursue', { targetArmyId: enemy.id });
    await pass(40, 0.5);
    const armies = await armiesFor(t, alice);
    expect(armies.map((a) => a.id)).toEqual([enemy.id]);
    // A quarter, and 15 percent more with antibiotics.
    expect((await find(alice, hospital)).contents).toEqual({ infantry: 24 });
    expect((await find(bob, yard)).contents).toEqual({ iron: 200, copper: 50 });

    const moved = await post(alice, hospital, 'transfer-units', {
      toBuildingId: hers,
      units: { infantry: 24 },
    });
    expect(moved.statusCode).toBe(200);
  });

  it('inflatable tanks fool a radio tower', async () => {
    const studio = await place(bob, 'film_studio', 14, 10);
    const camp = await place(bob, 'outpost', 15, 10);
    await adjust(bob, { crude_oil: 100 });
    const job = await post(bob, studio, 'jobs', { recipeId: 'inflatable_tank', quantity: 10 });
    expect(job.statusCode).toBe(201);
    await pass(2);
    const units = { inflatable_tank: 10 };
    expect((await find(bob, studio)).contents).toEqual(units);
    await post(bob, studio, 'transfer-units', { toBuildingId: camp, units });

    await place(alice, 'radio_tower', 10, 10);
    const look = async (): Promise<IntelligenceResponse> =>
      (await alice.request('GET', '/api/intelligence')).json();
    expect((await look()).garrisons).toEqual({ [camp]: { tank: 10 } });
    const army = await deploy(bob, camp, units);
    expect(await look()).toMatchObject({
      armies: { [army.id]: { tank: 10 } },
      garrisons: { [camp]: {} },
    });
  });
});

describe('the clock tower', () => {
  it('is one of a kind, and everybody hears of it', async () => {
    const announce = vi.spyOn(publish, 'publishToWorld');
    const farm = await place(alice, 'farm', 2, 5);
    await alice.mustBuild({ buildingType: 'clock_tower', x: 25, y: 15 });
    expect(error(await bob.build({ buildingType: 'clock_tower', x: 20, y: 5 }))).toBe(
      'LIMIT_REACHED',
    );
    expect((await find(alice, farm)).production?.ratePerHour).toBe(20);
    await pass(48);
    expect((await find(alice, farm)).production?.ratePerHour).toBe(23);
    const told = announce.mock.calls
      .filter(([, , event]) => event === 'world.announcement')
      .map(([, , , payload]) => (payload as { message: string }).message);
    expect(told).toEqual([
      'Alice has begun to build the Clock Tower at (25, 15).',
      'Alice has completed the Clock Tower at (25, 15).',
    ]);
  });
});
