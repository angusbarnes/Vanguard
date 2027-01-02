import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, Convoy, OwnedBuilding } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { constructionCost } from '@vanguard/game-engine';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { inTurn } from '../../apps/server/src/world/queue';
import { seenBy } from './helpers/area';
import {
  addPlayer,
  capitalAt,
  give,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Convoys on the server (spec 8.10): that goods leave, travel, arrive and are robbed. */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let capital: string;
let depot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/** Alice has a capital at (2, 10) and a warehouse at (20, 10), three hours away. */
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const player of [alice, bob]) {
    await player.balances();
    const res = await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets: { wood: 5000, iron: 5000 },
      reason: 'setup',
    });
    expect(res.statusCode).toBe(200);
  }
  capital = (await alice.mustBuild(capitalAt(2, 10))).building.id;
  depot = await place(alice, 'warehouse', 20, 10);
  t.clock.advanceHours(2);
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const work = () => runWorker(t, worldId);
const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const find = async (player: TestPlayer, id: string): Promise<OwnedBuilding> =>
  (await player.buildings()).buildings.find((b) => b.id === id)!;
/** All convoys as a player sees them. */
const list = async (player: TestPlayer): Promise<Convoy[]> => {
  const own: Convoy[] = (await player.request('GET', '/api/convoys')).json().convoys;
  return [...own, ...(await seenBy(t, player)).convoys.values()].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  );
};
const post = (from: string, to: string, goods: Record<string, number>, player = alice) =>
  player.request('POST', '/api/convoys', { fromBuildingId: from, toBuildingId: to, goods });
async function send(from: string, to: string, goods: Record<string, number>, player = alice) {
  const res = await post(from, to, goods, player);
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json().convoy as Convoy;
}
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

async function fill(buildingId: string, assets: Record<string, number>) {
  const [row] = await t.ctx.db.select().from(buildings).where(eq(buildings.id, buildingId));
  await inTurn(t.ctx, async (tx) =>
    postTransaction(tx, {
      worldId,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: null,
      description: 'setup',
      gameTime: t.clock.now().getTime(),
      entries: transferEntries(
        await getSystemAccountId(tx, worldId, 'admin'),
        row!.inventoryAccountId,
        assets,
      ),
    }),
  );
}
/** An army of Bob's from a barracks of his. */
async function deploy(x: number, y: number, units: Record<string, number>): Promise<Army> {
  const camp = await place(bob, 'barracks', x, y);
  t.clock.advanceHours(2);
  await fill(camp, units);
  const res = await bob.request('POST', '/api/armies', {
    from: { type: 'building', id: camp },
    units,
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json().army;
}

describe('sending goods', () => {
  it('takes them out of one store, and puts them into the other three hours later', async () => {
    const { wood } = await alice.balances();
    const convoy = await send(capital, depot, { wood: 600 });
    expect(convoy).toMatchObject({ kind: 'transfer', size: 600, goods: { wood: 600 } });
    expect(Date.parse(convoy.arrivalAt) - t.clock.now().getTime()).toBe(3 * 3_600_000);
    expect((await alice.balances()).wood).toBe(wood! - 600);
    // Everyone sees that it is there, and nobody else what is in it.
    expect(await list(bob)).toMatchObject([
      { id: convoy.id, size: 600, goods: null, toBuildingId: null },
    ]);
    expect((await find(alice, depot)).freeSpace).toBe(100_000 - 600);

    t.clock.advanceHours(2.9);
    await work();
    expect((await find(alice, depot)).contents).toEqual({});
    t.clock.advanceHours(0.2);
    await work();
    expect((await find(alice, depot)).contents).toEqual({ wood: 600 });
    expect((await find(alice, depot)).freeSpace).toBe(100_000 - 600);
    expect(await list(alice)).toEqual([]);

    const before = (await alice.balances()).wood!;
    await send(depot, capital, { wood: 100 });
    t.clock.advanceHours(3);
    await work();
    // The capital has an income of its own, a few pieces of wood.
    expect((await alice.balances()).wood! - before - 100).toBeLessThan(5);
    expect((await alice.balances()).wood).toBeGreaterThanOrEqual(before + 100);
  });

  it('works between two of the player’s own stores with room for the goods', async () => {
    await give(t, worldId, alice, constructionCost(t.ctx.definitions.buildings.get('capital')!, 1));
    const second = (await alice.mustBuild(capitalAt(10, 18))).building.id;
    t.clock.advanceHours(6);
    expect(code(await post(capital, second, { wood: 1 }))).toBe('SAME_STORE');
    expect(code(await post(capital, depot, { wood: 1 }, bob))).toBe('BUILDING_NOT_FOUND');
    const outpost = await place(alice, 'outpost', 22, 10);
    t.clock.advanceHours(1);
    expect(code(await post(capital, outpost, { wood: 1 }))).toBe('NOT_A_STORE');
    expect(code(await post(capital, depot, {}))).toBe('NOTHING_CHOSEN');
    expect(code(await post(capital, depot, { wood: 1_000_000 }))).toBe('WAREHOUSE_FULL');
    await fill(depot, { iron: 99_000 });
    await send(capital, depot, { wood: 900 });
    expect(code(await post(capital, depot, { wood: 101 }))).toBe('WAREHOUSE_FULL');
  });

  it('turns to another store when its own is destroyed', async () => {
    await send(capital, depot, { wood: 600 });
    t.clock.advanceHours(1);
    await work();
    const { wood } = await alice.balances();
    const { loadBuildings } = await import('../../apps/server/src/buildings/records');
    const { destroyBuilding } = await import('../../apps/server/src/buildings/destruction');
    await inTurn(t.ctx, async (tx) => {
      const [record] = await loadBuildings(tx, { id: depot });
      await destroyBuilding(t.ctx, tx, record!, {
        at: t.clock.now().getTime(),
        playerId: bob.id,
        captured: {},
        armyAccountId: (await bob.assets()).accountId,
        loot: false,
        description: 'test',
      });
    });
    await alice.request('POST', `/api/buildings/${capital}/name`, { name: 'Home' });
    const [turned] = await list(alice);
    expect(turned).toMatchObject({ toBuildingId: capital });
    t.clock.advanceHours(1.01);
    await work();
    expect((await alice.balances()).wood).toBeGreaterThanOrEqual(wood! + 600);
  });
});

describe('raiding', () => {
  it('brings the goods to the raider by a convoy of their own', async () => {
    const lair = await place(bob, 'warehouse', 12, 16);
    const army = await deploy(11, 13, { cavalry: 10 });
    const convoy = await send(capital, depot, { wood: 500 });
    const order = await bob.request('POST', `/api/armies/${army.id}/raid`, {
      convoyId: convoy.id,
    });
    expect(order.statusCode).toBe(200);
    expect(order.json().army.raidingConvoyId).toBe(convoy.id);
    t.clock.advanceHours(1.6);
    await work();
    // Ten horses carry 200.
    const seen = await list(alice);
    expect(seen).toHaveLength(2);
    expect(seen.find((c) => c.id === convoy.id)?.goods).toEqual({ wood: 300 });
    const own = (await list(bob)).find((c) => c.kind === 'plunder');
    expect(own).toMatchObject({ toBuildingId: lair, goods: { wood: 200 } });
    t.clock.advanceHours(3);
    await work();
    expect((await find(bob, lair)).contents).toEqual({ wood: 200 });
    expect((await find(alice, depot)).contents).toEqual({ wood: 300 });
  });

  it('happens to every convoy that passes an army told to raid', async () => {
    const army = await deploy(11, 11, { infantry: 5 });
    const set = await bob.request('POST', `/api/armies/${army.id}/raiding`, { raiding: true });
    expect(set.json().army.raiding).toBe(true);
    expect(
      code(await bob.request('POST', `/api/armies/${army.id}/raid`, { convoyId: army.id })),
    ).toBe('CONVOY_NOT_FOUND');
    await send(capital, depot, { wood: 60 });
    const before = (await bob.balances()).wood!;
    t.clock.advanceHours(4);
    await work();
    expect((await find(alice, depot)).contents).toEqual({});
    // Bob has no store, so it reaches his main inventory at once.
    expect((await bob.balances()).wood).toBe(before + 60);
  });
});

it('arrives before what happens later, however late the worker is', async () => {
  await alice.request('POST', `/api/buildings/${depot}/logistics`, { autoSupply: true });
  const camp = await place(alice, 'barracks', 21, 10);
  t.clock.advanceHours(2);
  await fill(camp, { infantry: 40 });
  await alice.request('POST', '/api/armies', {
    from: { type: 'building', id: camp },
    units: { infantry: 40 },
  });
  await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: alice.id,
    assets: { ammunition: 500 },
    reason: 'setup',
  });
  // The barracks reach the main inventory as well, so empty that.
  const { ammunition } = await alice.balances();
  await send(capital, depot, { ammunition: ammunition! });
  t.clock.advanceHours(10);
  await work();
  const [army] = (await alice.request('GET', '/api/armies')).json().armies as Army[];
  expect(army!.supplies!.carried.ammunition).toBe(96);
  expect((await find(alice, depot)).contents.ammunition).toBe(
    ammunition! - (96 - (500 - ammunition!)),
  );
});
