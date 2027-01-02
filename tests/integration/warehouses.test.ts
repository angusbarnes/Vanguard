import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assetInstances, buildings, players } from '@vanguard/db';
import { instanceTransferEntries, transferEntries } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { createUniqueAsset, postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
  stopCollections,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Warehouses on the server (spec 8.9): storing, collecting, supplying and paying. */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let admin: TestPlayer;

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
  admin = await addPlayer(t, 'Admin');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, admin.id));
  await adjust({ wood: 5000, iron: 5000 });
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

async function adjust(assets: Record<string, number>) {
  await alice.balances(); // Joins the world.
  const res = await admin.request('POST', '/api/admin/assets/adjust', {
    playerId: alice.id,
    assets,
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
}
const place = async (buildingType: string, x: number, y: number) =>
  (await alice.mustBuild({ buildingType, x, y })).building.id;
async function pass(hours: number) {
  t.clock.advanceHours(hours);
  await runWorker(t, worldId);
}
const find = async (id: string): Promise<OwnedBuilding> =>
  (await alice.buildings()).buildings.find((b) => b.id === id)!;
const contents = async (id: string) => (await find(id)).contents;
const post = (id: string, what: string, payload: object) =>
  alice.request('POST', `/api/buildings/${id}/${what}`, payload);
const error = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

/** Puts things into a building from nowhere. */
async function fill(id: string, assets: Record<string, number>, trophies = 0) {
  const { inventoryAccountId } = await find(id);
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

/** A capital at (5, 3) and a finished warehouse. */
async function store(x = 8, y = 3) {
  await alice.mustBuild(capitalAt(5, 3));
  const id = await place('warehouse', x, y);
  t.clock.advanceHours(2);
  return id;
}

describe('storing', () => {
  it('moves goods in and out beside a capital, and has a name', async () => {
    const id = await store();
    const held = (await alice.balances()).wood!;
    const stored = await post(id, 'stock', { direction: 'in', goods: { wood: 300, iron: 20 } });
    expect(stored.statusCode).toBe(200);
    expect(stored.json().balances.wood).toBe(held - 300);
    expect(await find(id)).toMatchObject({
      contents: { wood: 300, iron: 20 },
      freeSpace: 100_000 - 320,
    });
    expect((await post(id, 'stock', { direction: 'out', goods: { wood: 100 } })).statusCode).toBe(
      200,
    );
    expect(await contents(id)).toEqual({ wood: 200, iron: 20 });
    const tooMuch = await post(id, 'stock', { direction: 'out', goods: { wood: 201 } });
    expect(error(tooMuch)).toBe('INSUFFICIENT_ASSETS');
    expect(error(await post(id, 'collect', {}))).toBe('IS_A_WAREHOUSE');

    expect((await post(id, 'name', { name: 'North Depot' })).statusCode).toBe(200);
    expect((await find(id)).name).toBe('North Depot');
  });

  it('takes a convoy where there is no capital', async () => {
    const id = await store(20, 10);
    const res = await post(id, 'stock', { direction: 'in', goods: { wood: 1 } });
    expect(error(res)).toBe('NO_CAPITAL_NEARBY');
  });

  it('ends at 100,000 goods and trophies together, and never holds units', async () => {
    const id = await store();
    const [banner] = await fill(id, { iron: 99_990 }, 1);
    expect((await find(id)).freeSpace).toBe(9);
    expect(error(await post(id, 'stock', { direction: 'in', goods: { wood: 10 } }))).toBe(
      'WAREHOUSE_FULL',
    );
    expect((await post(id, 'stock', { direction: 'in', goods: { wood: 9 } })).statusCode).toBe(200);
    expect(error(await post(id, 'stock', { direction: 'in', goods: { infantry: 1 } }))).toBe(
      'UNKNOWN_ASSET',
    );

    const kept = async () =>
      (await alice.assets()).uniqueAssets.find((a) => a.instanceId === banner);
    expect((await kept())?.buildingId).toBe(id);
    const out = await post(id, 'stock', { direction: 'out', trophyIds: [banner] });
    expect(out.statusCode).toBe(200);
    expect((await kept())?.buildingId).toBeNull();
    expect((await post(id, 'stock', { direction: 'in', trophyIds: [banner] })).statusCode).toBe(
      200,
    );
    expect((await find(id)).freeSpace).toBe(0);
  });
});

describe('collecting', () => {
  it('takes what fits, and leaves the rest in the building', async () => {
    const id = await store(8, 3);
    const farm = await place('farm', 7, 3); // In reach of the capital as well.
    const held = (await alice.balances()).potatoes ?? 0;
    await post(id, 'logistics', { autoCollect: true });
    await pass(1);
    expect((await contents(id)).potatoes).toBe(20);
    expect((await alice.balances()).potatoes ?? 0).toBe(held);

    const { potatoes } = await contents(id);
    await fill(id, { iron: 100_000 - potatoes! - 5 });
    await pass(1);
    expect((await contents(id)).potatoes).toBe(25);
    expect((await alice.balances()).potatoes ?? 0).toBe(held);
    expect((await contents(farm)).potatoes).toBe(15);
  });

  it('works far from any capital, but only within five tiles and when wanted', async () => {
    const id = await store(20, 10);
    const near = await place('farm', 20, 15);
    await pass(1);
    expect((await contents(near)).potatoes).toBe(20);
    await post(id, 'logistics', { autoCollect: true });
    await pass(1);
    expect((await contents(id)).potatoes).toBe(40);

    await t.edit((db) => db.update(buildings).set({ tileY: 16 }).where(eq(buildings.id, near)));
    await pass(1);
    expect((await contents(near)).potatoes).toBe(20);
  });
});

it('a fulfillment centre stores, but neither collects nor supplies', async () => {
  await adjust({ iron: 50_000, gold: 50_000 });
  await alice.mustBuild(capitalAt(5, 3));
  // Whatever it costs today.
  await adjust(t.ctx.definitions.buildings.get('fulfillment_centre')!.construction.cost);
  const id = await place('fulfillment_centre', 20, 10);
  const farm = await place('farm', 20, 11);
  t.clock.advanceHours(24);
  for (const settings of [{ autoCollect: true }, { autoSupply: true }]) {
    const refused = await post(id, 'logistics', settings);
    expect([refused.statusCode, error(refused)]).toEqual([409, 'NOT_AUTOMATIC']);
  }
  // Nor if it was switched on before its definition changed.
  await t.edit((db) =>
    db.update(buildings).set({ autoCollect: true, autoSupply: true }).where(eq(buildings.id, id)),
  );
  await pass(2);
  expect((await contents(id)).potatoes).toBeUndefined();
  expect((await contents(farm)).potatoes).toBeGreaterThan(0);
});

it('buildings and research can cost resources, goods and coins together', async () => {
  const cost = { wood: 10, engines: 2, coins: 50 };
  const { definitions } = t.ctx;
  const mine = definitions.buildings.get('mine')!;
  const project = [...definitions.research.values()].find((r) => r.prerequisites.length === 0)!;
  await alice.mustBuild(capitalAt(5, 3));
  await alice.mustBuild(mineAt(2, 0)); // The free one.
  await place('university', 6, 5);
  t.clock.advanceHours(24);
  t.ctx.definitions = {
    ...definitions,
    buildings: new Map([
      ...definitions.buildings,
      ['mine', { ...mine, construction: { ...mine.construction, cost } }],
    ]),
    research: new Map([...definitions.research, [project.id, { ...project, cost }]]),
  };
  try {
    await adjust({ engines: 3, coins: 100 });
    const started = await alice.request('POST', '/api/research/start', { researchId: project.id });
    expect(started.statusCode).toBe(201);
    expect(await alice.balances()).toMatchObject({ engines: 1 });
    expect(await alice.coins()).toBe(50);
    const refused = await alice.build(mineAt(3, 0));
    expect([refused.statusCode, error(refused)]).toEqual([409, 'INSUFFICIENT_ASSETS']);
    await adjust({ engines: 1 });
    await alice.mustBuild(mineAt(3, 0));
    const left = await alice.balances();
    expect([left.engines ?? 0, await alice.coins()]).toEqual([0, 0]);
  } finally {
    t.ctx.definitions = definitions;
  }
});

describe('supplying', () => {
  it('feeds houses and animals from the warehouse beside them, not from the main inventory', async () => {
    const id = await store(20, 10);
    await place('farm', 5, 18);
    const house = await place('house', 21, 10);
    const coop = await place('chicken_farm', 20, 11);
    await adjust({ potatoes: 100, wheat: 100 });
    await fill(id, { potatoes: 100, wheat: 14 });
    t.clock.advanceHours(1);
    await post(id, 'logistics', { autoSupply: true });
    const { potatoes } = await alice.balances(); // Until now, people ate from there.
    expect((await post(coop, 'recipe', { recipeId: 'eggs' })).statusCode).toBe(200);
    expect((await contents(id)).wheat).toBe(4);
    expect((await alice.balances()).wheat).toBe(100);
    await pass(2);
    expect((await find(house)).population).toBeGreaterThan(0);
    expect((await contents(id)).potatoes).toBeLessThan(100);
    expect((await alice.balances()).potatoes).toBe(potatoes);
    // The rest of the feed comes from the main inventory.
    expect((await contents(id)).wheat ?? 0).toBe(0);
    expect((await alice.balances()).wheat).toBeLessThan(100);
  });

  it('gives ammunition to an army that comes out of a barracks', async () => {
    const id = await store(20, 10);
    const camp = await place('barracks', 22, 10);
    t.clock.advanceHours(3);
    await fill(id, { ammunition: 30 });
    await fill(camp, { infantry: 40 });
    await adjust({ ammunition: 50 });
    await post(id, 'logistics', { autoSupply: true });
    const res = await alice.request('POST', '/api/armies', {
      from: { type: 'building', id: camp },
      units: { infantry: 40 },
    });
    expect(res.json().army.supplies.carried.ammunition).toBe(80);
    expect((await contents(id)).ammunition ?? 0).toBe(0);
    expect((await alice.balances()).ammunition ?? 0).toBe(0);
  });
});

async function destroy(id: string) {
  const { destroyBuilding } = await import('../../apps/server/src/buildings/destruction');
  const { loadBuildings } = await import('../../apps/server/src/buildings/records');
  const { accountId } = await alice.assets();
  await inTurn(t.ctx, async (tx) => {
    const [record] = await loadBuildings(tx, { id });
    await destroyBuilding(t.ctx, tx, record!, {
      at: t.clock.now().getTime(),
      playerId: alice.id,
      captured: {},
      armyAccountId: accountId,
      loot: true,
      description: 'test',
    });
  });
}

describe('what orders are paid from', () => {
  const source = (goodsFrom: string) => alice.request('PUT', '/api/stores/paying', { goodsFrom });
  const wood = async (id: string) => (await contents(id)).wood ?? 0;

  it('is the fullest store and then the next, unless the player chooses one', async () => {
    const id = await store();
    const far = await place('warehouse', 12, 12);
    await stopCollections(t);
    t.clock.advanceHours(2);
    const cost = t.ctx.definitions.buildings.get('outpost')!.construction.cost.wood!;
    // The oldest has all it takes, but the other one holds more things.
    await fill(id, { wood: 1000, iron: 1000 });
    await fill(far, { wood: cost - 10, iron: 50_000 });
    const main = (await alice.balances()).wood!;
    expect((await alice.assets()).goodsFrom).toBe('automatic');
    await place('outpost', 12, 3);
    expect(await wood(far)).toBe(0);
    expect((await alice.balances()).wood).toBe(main - 10); // The next fullest.
    expect(await wood(id)).toBe(1000);

    expect((await source(id)).json()).toEqual({ goodsFrom: id });
    expect((await alice.assets()).goodsFrom).toBe(id);
    await place('outpost', 15, 3);
    expect(await wood(id)).toBe(1000 - cost);

    // Nothing but the chosen one pays, whatever there is elsewhere.
    await source(far);
    const refused = await alice.build({ buildingType: 'outpost', x: 18, y: 3 });
    expect(error(refused)).toBe('INSUFFICIENT_ASSETS');
    await source('main');
    await place('outpost', 18, 3);
    expect((await alice.balances()).wood).toBe(main - 10 - cost);
  });

  it('is any store again when the chosen one is lost', async () => {
    const id = await store();
    expect(error(await source(alice.id))).toBe('STORE_NOT_FOUND');
    expect((await source('nowhere')).statusCode).toBe(400);
    await source(id);
    await destroy(id);
    expect((await alice.assets()).goodsFrom).toBe('automatic');
    await place('outpost', 12, 3);
  });
});

it('gives trophies back to their owner when it is destroyed', async () => {
  const id = await store();
  const [banner] = await fill(id, { iron: 100 }, 1);
  const { accountId } = await alice.assets();
  await destroy(id);
  const [instance] = await t.ctx.db
    .select()
    .from(assetInstances)
    .where(eq(assetInstances.id, banner!));
  expect(instance?.accountId).toBe(accountId);
});
