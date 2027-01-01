import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, Convoy, OwnedBuilding, Trade } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as seeds from '../../apps/server/src/battles/seeds';
import * as publish from '../../apps/server/src/realtime/publish';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** The limit of the main inventory, on every way that goods can arrive, and the keep (spec 8.13). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let limit: number;
/** Alice's, at (5, 10), with a warehouse beside it at (7, 10). */
let capital: string;
let depot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
  limit = t.ctx.definitions.config.mainInventoryLimit;
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  vi.spyOn(seeds, 'newBattleSeed').mockReturnValue(2);
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const player of [alice, bob]) await setTo(player, { wood: 9000, iron: 9000, copper: 9000 });
  capital = await place(alice, 'capital', 5, 10);
  depot = await place(alice, 'warehouse', 7, 10);
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const work = () => runWorker(t, worldId);
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const find = async (player: TestPlayer, id: string): Promise<OwnedBuilding> =>
  (await player.buildings()).buildings.find((b) => b.id === id)!;

/** An admin may give as much as they like. */
async function adjust(player: TestPlayer, assets: Record<string, number>) {
  const res = await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: player.id,
    assets,
    reason: 'setup',
  });
  expect(res.statusCode).toBe(200);
}
async function setTo(player: TestPlayer, amounts: Record<string, number>) {
  const held = await player.balances();
  await adjust(
    player,
    Object.fromEntries(
      Object.entries(amounts)
        .map(([id, n]) => [id, n - (held[id] ?? 0)] as const)
        .filter(([, n]) => n !== 0),
    ),
  );
}
/** Builds something that is finished at once. */
async function place(player: TestPlayer, buildingType: string, x: number, y: number) {
  const { building } = await player.mustBuild(
    buildingType === 'mine' ? mineAt(x, y) : { ...capitalAt(x, y), buildingType },
  );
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
const move = (id: string, direction: 'in' | 'out', goods: Record<string, number>) =>
  alice.request('POST', `/api/buildings/${id}/stock`, { direction, goods });
const ship = (from: string, to: string, goods: Record<string, number>, player = alice) =>
  player.request('POST', '/api/convoys', { fromBuildingId: from, toBuildingId: to, goods });

describe('the limit of the main inventory', () => {
  it('leaves in the buildings what does not fit, by hand and every hour', async () => {
    const mine = await place(alice, 'mine', 3, 0);
    await setTo(alice, { iron: limit - 3 });
    t.clock.advanceHours(0.9);
    const made = (await find(alice, mine)).contents.iron!;
    expect(made).toBeGreaterThan(3);
    const res = await alice.request('POST', `/api/buildings/${mine}/collect`, {});
    expect(res.json()).toMatchObject({
      collected: { iron: 3 },
      leftBehind: { iron: made - 3 },
      balances: { iron: limit },
    });
    expect((await find(alice, mine)).contents.iron).toBe(made - 3);

    await setTo(alice, { iron: limit - 1 });
    t.clock.advanceHours(3);
    await work();
    expect((await alice.balances()).iron).toBe(limit);
    expect((await find(alice, mine)).contents.iron).toBeGreaterThan(made - 4);
  });

  it('takes nothing away, and holds for each item by itself', async () => {
    await setTo(alice, { iron: 3 * limit, wood: 0 });
    t.clock.advanceHours(24);
    await work();
    const { iron, wood } = await alice.balances();
    // The income of the capital is lost for iron, and comes in as usual for wood.
    expect(iron).toBe(3 * limit);
    expect(wood).toBeGreaterThan(0);
  });

  it('refuses what a player brings in from a warehouse or the market', async () => {
    await place(alice, 'bank', 9, 10);
    await place(bob, 'bank', 25, 15);
    await fill(depot, { iron: 500 });
    await setTo(alice, { iron: limit - 100 });
    expect(code(await move(depot, 'out', { iron: 101 }))).toBe('INVENTORY_FULL');
    expect((await move(depot, 'out', { iron: 60 })).statusCode).toBe(200);

    const order = (player: TestPlayer, body: object) =>
      player.request('POST', '/api/market/orders', { assetId: 'iron', ...body });
    expect((await order(bob, { side: 'sell', quantity: 1000 })).statusCode).toBe(200);
    await adjust(alice, { coins: 10_000 });
    expect(code(await order(alice, { side: 'buy', quantity: 41 }))).toBe('INVENTORY_FULL');
    const elsewhere = await order(alice, { side: 'buy', quantity: 41, warehouseId: depot });
    expect(elsewhere.statusCode).toBe(200);
    expect((await order(alice, { side: 'buy', quantity: 40 })).statusCode).toBe(200);
  });

  it('keeps room for convoys to any capital', async () => {
    const far = await place(alice, 'warehouse', 25, 10);
    await fill(far, { iron: 500 });
    await setTo(alice, { iron: limit - 100 });
    expect(code(await ship(far, capital, { iron: 101 }))).toBe('INVENTORY_FULL');
    expect((await ship(far, capital, { iron: 70 })).statusCode).toBe(201);
    expect(code(await ship(far, capital, { iron: 31 }))).toBe('INVENTORY_FULL');
    await fill(depot, { iron: 500 });
    expect(code(await move(depot, 'out', { iron: 31 }))).toBe('INVENTORY_FULL');
    expect((await move(depot, 'out', { iron: 30 })).statusCode).toBe(200);
    t.clock.advanceHours(4);
    await work();
    expect((await alice.balances()).iron).toBe(limit);
  });

  it('counts for both sides of a trade, but what is given back is always let in', async () => {
    await place(alice, 'trading_post', 9, 12);
    await place(bob, 'capital', 25, 10);
    await place(bob, 'trading_post', 25, 12);
    const offer = (goods: Record<string, number>, wanted: Record<string, number>) =>
      alice.request('POST', '/api/trades', { offer: { goods }, request: { goods: wanted } });
    const accept = (res: { json: () => { trade: Trade } }) =>
      bob.request('POST', `/api/trades/${res.json().trade.id}/accept`, {});

    await setTo(alice, { iron: limit, wood: 500 });
    expect(code(await offer({ wood: 10 }, { iron: 1 }))).toBe('INVENTORY_FULL');
    const gift = await offer({ iron: 50 }, { copper: 10 });
    expect(gift.statusCode).toBe(200);
    await setTo(bob, { iron: limit - 49 });
    expect(code(await accept(gift))).toBe('INVENTORY_FULL');
    await setTo(alice, { copper: limit - 9 });
    await setTo(bob, { iron: 0 });
    expect(code(await accept(gift))).toBe('PARTNER_INVENTORY_FULL');

    await setTo(alice, { iron: limit });
    const { id } = gift.json().trade as Trade;
    expect((await alice.request('POST', `/api/trades/${id}/cancel`)).statusCode).toBe(200);
    expect((await alice.balances()).iron).toBe(limit + 50);
  });
});

describe('a keep', () => {
  let keep: string;
  beforeEach(async () => {
    keep = await place(alice, 'keep', 6, 12);
  });

  /** Alice's army takes a warehouse of Bob's with this much iron in it. */
  async function plunderWarehouse(iron: number, prepare = async () => {}) {
    const target = await place(bob, 'warehouse', 20, 3);
    await fill(target, { iron });
    const camp = await place(alice, 'barracks', 16, 3);
    await fill(camp, { infantry: 200 });
    await prepare(); // What is built before is paid from the fullest store.
    const res = await alice.request('POST', '/api/armies', {
      from: { type: 'building', id: camp },
      units: { infantry: 200 },
    });
    const army = res.json().army as Army;
    await alice.request('POST', `/api/armies/${army.id}/attack`, { buildingId: target });
    t.clock.advanceHours(4);
    await work();
    const [row] = await t.ctx.db.select().from(buildings).where(eq(buildings.id, target));
    expect(row?.status).toBe('destroyed');
  }

  it('takes nothing from its owner, and gives everything back', async () => {
    await fill(keep, { iron: 400 });
    expect(code(await move(keep, 'in', { iron: 1 }))).toBe('LOOT_ONLY');
    expect(code(await ship(depot, keep, { iron: 1 }))).toBe('LOOT_ONLY');
    const switched = await alice.request('POST', `/api/buildings/${keep}/logistics`, {
      autoCollect: true,
    });
    expect(code(switched)).toBe('NOT_AUTOMATIC');

    expect((await move(keep, 'out', { iron: 100 })).statusCode).toBe(200);
    expect((await ship(keep, depot, { iron: 300 })).statusCode).toBe(201);
    t.clock.advanceHours(1);
    await work();
    expect((await find(alice, keep)).contents).toEqual({});
    expect((await find(alice, depot)).contents).toEqual({ iron: 300 });
  });

  it('gets the loot of a destroyed building', async () => {
    const { iron } = await alice.balances();
    await plunderWarehouse(1000);
    expect((await find(alice, keep)).contents).toEqual({ iron: 500 });
    expect((await alice.balances()).iron).toBeLessThan(iron! + 100);
  });

  it('sends what it has no room for to the main inventory, and the rest is lost', async () => {
    const { capacity } = t.ctx.definitions.buildings.get('keep')!.storage!;
    const told = vi.spyOn(publish, 'publishToPlayer');
    await plunderWarehouse(1000, async () => {
      await fill(keep, { wood: capacity - 100 });
      await setTo(alice, { iron: limit - 30 });
    });
    const { contents } = await find(alice, keep);
    expect(contents).toEqual({ wood: capacity - 100, iron: 100 });
    const messages = told.mock.calls.map(([, , , payload]) => JSON.stringify(payload)).join();
    expect(messages).toContain('There was no room for');
    expect((await alice.balances()).iron).toBe(limit);
  });

  it('is where plunder goes, even if a warehouse is closer', async () => {
    const near = await place(alice, 'warehouse', 15, 6);
    const from = await place(bob, 'warehouse', 10, 3);
    const to = await place(bob, 'warehouse', 28, 3);
    await fill(from, { wood: 500 });
    const camp = await place(alice, 'barracks', 18, 3);
    await fill(camp, { cavalry: 10 });
    const army = (
      await alice.request('POST', '/api/armies', {
        from: { type: 'building', id: camp },
        units: { cavalry: 10 },
      })
    ).json().army as Army;
    await alice.request('POST', `/api/armies/${army.id}/raiding`, { raiding: true });
    expect((await ship(from, to, { wood: 500 }, bob)).statusCode).toBe(201);
    t.clock.advanceHours(1.5);
    await work();
    const { convoys } = (await alice.request('GET', '/api/convoys')).json() as {
      convoys: Convoy[];
    };
    const plunder = convoys.find((c) => c.kind === 'plunder');
    expect(plunder).toMatchObject({ toBuildingId: keep, goods: { wood: 200 } });
    t.clock.advanceHours(4);
    await work();
    expect((await find(alice, keep)).contents).toEqual({ wood: 200 });
    expect((await find(alice, near)).contents).toEqual({});
  });
});
