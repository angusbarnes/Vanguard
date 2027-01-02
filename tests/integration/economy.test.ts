import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assetBalances, assetTransactions, buildings, players } from '@vanguard/db';
import { realTimeAt } from '@vanguard/game-engine';
import type {
  ClockTimeline,
  CollectResponse,
  GoodsTotalsResponse,
  TransactionsResponse,
} from '@vanguard/shared';
import { ensurePlayerAccount } from '../../apps/server/src/assets/accounts';
import { constructionCost } from '@vanguard/game-engine';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { setPresence } from '../../apps/server/src/realtime/presence';
import { purgeMovements } from '../../apps/server/src/workers/purge';
import { importWorldMap, WorldInUseError } from '../../apps/server/src/world/import';
import {
  addPlayer,
  capitalAt,
  give,
  collectorAt,
  GAME_MAP,
  GAME_WORLD_KEY,
  importGameWorld,
  lumbermillAt,
  mineAt,
  runWorker,
  stopCollections,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY }, { paidProducers: true });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
});
// Every scenario, whatever it did, must leave a consistent ledger (spec 24.3).
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const GRANT = { wood: 500, iron: 200, copper: 100, gold: 50, crude_oil: 10 };
const makeAdmin = (p: TestPlayer) =>
  t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, p.id));
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const collect = (p: TestPlayer, id: string, assets?: Record<string, number>) =>
  p.request('POST', `/api/buildings/${id}/collect`, assets ? { assets } : {});
const collectAll = async (p: TestPlayer) =>
  (await p.request('POST', '/api/buildings/collect-all', {})).json<CollectResponse>();
const ironIn = async (p: TestPlayer, id: string) =>
  (await p.buildings()).buildings.find((b) => b.id === id)?.contents.iron ?? 0;

describe('joining the world', () => {
  it('pays the starting grant exactly once, even for simultaneous first requests', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => alice.balances()));
    expect(results.every((b) => b.wood === 500)).toBe(true);
    expect(await alice.balances()).toEqual(GRANT);
    const grants = await t.ctx.db.select().from(assetTransactions);
    expect(grants.map((g) => g.transactionType)).toEqual(['GRANT']);
  });
});

describe('construction', () => {
  it('charges the cost, then completes at the right game time while the owner is offline', async () => {
    const { building, balances } = await alice.mustBuild(mineAt(2, 0));
    expect(balances).toEqual({ ...GRANT, wood: 440, iron: 180 });
    expect(building).toMatchObject({ status: 'under_construction', ownerName: 'Alice' });
    expect((await alice.assets()).uniqueAssets.map((a) => a.assetId)).toEqual(['mine']);

    t.clock.advanceHours(1.9);
    await runWorker(t, worldId);
    const row = async () => (await t.ctx.db.select().from(buildings))[0];
    expect((await row())?.status).toBe('under_construction');

    t.clock.advanceHours(3); // The worker only gets to it 2.9 hours late...
    await runWorker(t, worldId);
    expect((await row())?.status).toBe('active');
    // ...but production counts from the scheduled time.
    const [mine] = (await alice.buildings()).buildings;
    expect(mine?.production).toMatchObject({ ratePerHour: 10, capacity: 120, stored: 29 });
  });

  it('reports a due building as active before the worker has run', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(4);
    const res = await collect(alice, building.id);
    expect(res.json<CollectResponse>().collected).toEqual({ iron: 20 });
    // The late completion event then has nothing left to do.
    await runWorker(t, worldId);
    expect((await collect(alice, building.id)).json<CollectResponse>().collected).toEqual({});
  });

  it('enforces the placement rules', async () => {
    expect(code(await alice.build(mineAt(5, 5)))).toBe('DEPOSIT_NOT_AVAILABLE');
    expect(code(await alice.build({ buildingType: 'mine', x: 2, y: 0 }))).toBe('DEPOSIT_REQUIRED');
    expect(code(await alice.build(capitalAt(0, 1)))).toBe('TERRAIN_NOT_ALLOWED'); // mountains
    expect(code(await alice.build(capitalAt(1, 1)))).toBe('TERRAIN_NOT_ALLOWED'); // water
    expect((await alice.build(capitalAt(99, 1))).statusCode).toBe(404);
    expect(code(await alice.build({ buildingType: 'castle', x: 2, y: 0 }))).toBe(
      'UNKNOWN_BUILDING_TYPE',
    );
    await alice.mustBuild(mineAt(0, 1, 'gold')); // mines may stand on mountains
    await alice.mustBuild(lumbermillAt(10, 9)); // next to the wood
    expect(code(await bob.build(lumbermillAt(12, 11)))).toBe('DEPOSIT_IN_USE');
    expect(code(await bob.build(capitalAt(10, 9)))).toBe('TILE_OCCUPIED');
    expect(await bob.balances()).toEqual(GRANT);
  });

  it('rejects a building the player cannot afford, leaving nothing behind', async () => {
    await makeAdmin(bob);
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: alice.id,
      assets: { wood: -480 },
      reason: 'test setup',
    });
    const res = await alice.build(mineAt(2, 0));
    expect(res.statusCode).toBe(409);
    expect(code(res)).toBe('INSUFFICIENT_ASSETS');
    expect(await alice.balances()).toEqual({ ...GRANT, wood: 20 });
    expect((await alice.assets()).uniqueAssets).toEqual([]);
    expect(await t.ctx.db.select().from(buildings)).toEqual([]);
  });

  it('gives a contested tile to exactly one of two players', async () => {
    await Promise.all([alice.balances(), bob.balances()]);
    const results = await Promise.all([
      alice.build(mineAt(3, 0)),
      bob.build(mineAt(3, 0, 'copper')),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect(await t.ctx.db.select().from(buildings)).toHaveLength(1);
  });

  it('never spends the same resources twice', async () => {
    await makeAdmin(bob);
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: alice.id,
      assets: { wood: -400 }, // leaves 100: enough for one mine, not two
      reason: 'test setup',
    });
    const results = await Promise.all([alice.build(mineAt(2, 0)), alice.build(mineAt(3, 0))]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    expect((await alice.balances()).wood).toBe(40);
  });
});

describe('building projects', () => {
  const HOUR = 3_600_000;
  const start = Date.parse('2030-01-01T00:00:00Z');
  /** Hours from the start of the test. */
  const hours = (iso: string) => (Date.parse(iso) - start) / HOUR;
  const outpost = async (x: number) =>
    (await alice.mustBuild({ buildingType: 'outpost', x, y: 5 })).building;
  const times = async () =>
    (await alice.buildings()).buildings
      .sort((a, b) => a.x - b.x)
      .map((b) => [hours(b.constructionStartedAt), hours(b.constructionCompletesAt)]);

  beforeEach(async () => {
    await makeAdmin(bob);
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: alice.id,
      assets: { wood: 5000, iron: 5000, copper: 5000, gold: 5000 },
      reason: 'setup',
    });
  });

  it('progress five at a time, and the others follow in order', async () => {
    for (let x = 0; x < 4; x++) await outpost(x);
    await alice.mustBuild({ buildingType: 'barracks', x: 4, y: 5 }); // 2 hours
    const { wood } = await alice.balances();
    const sixth = await outpost(5);
    expect(sixth.status).toBe('under_construction');
    expect((await alice.balances()).wood).toBe(wood! - 80); // Paid when ordered.
    for (let x = 6; x < 10; x++) await outpost(x);
    const [now, next] = [
      [0, 1],
      [1, 2],
    ];
    const plan = [now, now, now, now, [0, 2], next, next, next, next, [2, 3]];
    expect(await times()).toEqual(plan);

    // Bob has builders of his own.
    const other = await bob.mustBuild({ buildingType: 'outpost', x: 20, y: 5 });
    expect(hours(other.building.constructionStartedAt)).toBe(0);
    // A free capital needs no builder.
    expect((await alice.mustBuild(capitalAt(5, 8))).building.status).toBe('active');

    // Nobody has to be there for the next to begin.
    t.clock.advanceHours(1.5);
    const active = async () =>
      (await alice.buildings()).buildings.filter(
        (b) => b.status === 'active' && b.buildingType !== 'capital',
      ).length;
    expect(await active()).toBe(4);
    t.clock.advanceHours(1.5);
    await runWorker(t, worldId);
    expect(await active()).toBe(10);
  });
});

describe('collection', () => {
  const activeMine = async (p: TestPlayer) => {
    const { building } = await p.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(2);
    await runWorker(t, worldId);
    return building.id;
  };

  it('looking does not write; collecting moves everything and restarts a full store', async () => {
    const id = await activeMine(alice);
    t.clock.advanceHours(50); // far beyond the 12 hours of storage
    const before = await t.ctx.db.select().from(assetTransactions);
    const inventory = await alice.request('GET', `/api/buildings/${id}/inventory`);
    expect(inventory.json().balances).toEqual({ iron: 120 });
    expect(await t.ctx.db.select().from(assetTransactions)).toHaveLength(before.length);

    const res = (await collect(alice, id)).json<CollectResponse>();
    expect(res.collected).toEqual({ iron: 120 });
    expect(res.balances.iron).toBe(300);
    t.clock.advanceHours(1);
    expect((await collect(alice, id)).json<CollectResponse>().collected).toEqual({ iron: 10 });
  });

  it('collects chosen amounts and keeps the rest', async () => {
    const id = await activeMine(alice);
    t.clock.advanceHours(5);
    expect(code(await collect(alice, id, { iron: 51 }))).toBe('INSUFFICIENT_ASSETS');
    expect((await collect(alice, id, { iron: 30 })).json().collected).toEqual({ iron: 30 });
    const [mine] = (await alice.buildings()).buildings;
    expect(mine?.production).toMatchObject({ stored: 20 });
  });

  it('pays out once when collected several times at the same moment', async () => {
    const id = await activeMine(alice);
    t.clock.advanceHours(5);
    const results = await Promise.all([
      collect(alice, id),
      collect(alice, id),
      collectAll(alice).then(() => null),
      collect(alice, id),
    ]);
    expect(results.every((r) => r === null || r.statusCode === 200)).toBe(true);
    expect((await alice.balances()).iron).toBe(180 + 50);
  });

  it('refuses unfinished buildings and other players', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    expect(code(await collect(alice, building.id))).toBe('BUILDING_NOT_READY');
    t.clock.advanceHours(5);
    expect((await collect(bob, building.id)).statusCode).toBe(404);

    const seenByBob = (await bob.request('GET', `/api/buildings/${building.id}`)).json();
    expect(seenByBob.owned).toBe(false);
    expect(seenByBob.building).not.toHaveProperty('production');
    const inventory = await bob.request('GET', `/api/buildings/${building.id}/inventory`);
    expect(inventory.statusCode).toBe(404);
    for (const accountId of [building.inventoryAccountId, (await alice.assets()).accountId]) {
      const url = `/api/assets/accounts/${accountId}`;
      expect((await alice.request('GET', url)).statusCode).toBe(200);
      expect((await bob.request('GET', url)).statusCode).toBe(404);
    }
  });
});

describe('capitals', () => {
  const capital = () => t.ctx.definitions.buildings.get('capital')!;
  it('founds the first capital free and instantly, and charges for the second', async () => {
    expect((await alice.buildings()).freeConstructions).toEqual(['capital']);
    const first = await alice.mustBuild(capitalAt(5, 3));
    expect(first.building.status).toBe('active');
    expect(first.balances).toEqual(GRANT);
    expect((await alice.buildings()).freeConstructions).toEqual([]);

    // A second is dearer than the list price.
    const cost = constructionCost(capital(), 1);
    await give(t, worldId, alice, cost);
    const second = await alice.mustBuild(capitalAt(20, 15));
    expect(second.building.status).toBe('under_construction');
    expect(second.balances).toEqual(GRANT);
  });

  it('founds only one free capital when two are requested at once', async () => {
    await give(t, worldId, alice, constructionCost(capital(), 1));
    const results = await Promise.all([
      alice.mustBuild(capitalAt(5, 3)),
      alice.mustBuild(capitalAt(20, 15)),
    ]);
    expect(results.map((r) => r.building.status).sort()).toEqual(['active', 'under_construction']);
  });

  it("keeps rivals out of a capital's radius, but not its owner", async () => {
    await alice.mustBuild(capitalAt(5, 3));
    expect(code(await bob.build(mineAt(2, 0)))).toBe('FOREIGN_LAND');
    expect((await alice.build(mineAt(2, 0))).statusCode).toBe(201);
    expect((await bob.build(mineAt(25, 0))).statusCode).toBe(201);
  });

  it('supply wood and iron every day, even to a player with nothing else', async () => {
    await alice.mustBuild(capitalAt(5, 3));
    t.clock.advanceHours(24);
    await runWorker(t, worldId);
    expect(await alice.balances()).toEqual({ ...GRANT, wood: 510, iron: 210 });

    // A second one adds as much again, counted from the day it is finished. It is
    // dearer than the first would have been, and the difference is given here.
    const dearer = Object.entries(constructionCost(capital(), 1)).map(
      ([id, n]) => [id, n - capital().construction.cost[id]!] as const,
    );
    await give(t, worldId, alice, Object.fromEntries(dearer));
    await alice.mustBuild(capitalAt(20, 15)); // Six hours, 300 wood and 150 iron.
    t.clock.advanceHours(30);
    await runWorker(t, worldId);
    expect(await alice.balances()).toMatchObject({ wood: 210 + 12 + 10, iron: 60 + 12 + 10 });
    const { days } = (await alice.request('GET', '/api/assets/totals')).json<GoodsTotalsResponse>();
    const income = days[0]?.flows.filter((f) => f.type === 'INCOME');
    // 54 hours of one capital, and 24 of the other.
    expect(income).toContainEqual({ type: 'INCOME', assetId: 'wood', gained: 32, lost: 0 });
  });
});

describe('stores', () => {
  it('collects for stores once per game hour, and for nobody else', async () => {
    await alice.mustBuild(capitalAt(5, 3));
    const hut = await collectorAt(t, alice, 0, 2);
    await alice.mustBuild(mineAt(2, 0)); // in range of the hut
    await alice.mustBuild(mineAt(3, 0)); // only in range of the capital
    t.clock.advanceHours(2);
    await runWorker(t, worldId);

    t.clock.advanceHours(0.5);
    await runWorker(t, worldId);
    expect(await ironIn(alice, hut)).toBe(0);
    t.clock.advanceHours(0.5);
    await runWorker(t, worldId);
    expect(await ironIn(alice, hut)).toBe(10);

    // A worker that was down for a day catches up without losing production,
    // even though storage only holds 12 hours.
    t.clock.advanceHours(24);
    await runWorker(t, worldId);
    expect(await ironIn(alice, hut)).toBe(250);
    const other = (await alice.buildings()).buildings.find((b) => b.x === 3)?.production;
    expect(other?.stored).toBe(other?.capacity);
  });

  it('collects for 12 hours after its owner has left, and the buildings fill up after that', async () => {
    await alice.mustBuild(capitalAt(5, 3));
    const hut = await collectorAt(t, alice, 2, 2);
    await alice.mustBuild(mineAt(2, 0)); // ready at 02:00
    t.clock.advanceHours(4.5);
    await runWorker(t, worldId);
    await setPresence(t.ctx, worldId, alice.id, false); // gone at 04:30
    // Coming back for a moment starts the time anew.
    t.clock.advanceHours(1);
    await setPresence(t.ctx, worldId, alice.id, true);
    await setPresence(t.ctx, worldId, alice.id, false); // gone at 05:30
    await setPresence(t.ctx, worldId, alice.id, false); // and still gone
    t.clock.advanceHours(100);
    await runWorker(t, worldId);

    // The last collection is on the minute, not on the hour.
    expect(await ironIn(alice, hut)).toBe(155);
    const income = Math.floor((105 / 24) * 10); // The capital itself still pays.
    expect((await alice.balances()).iron).toBe(180 + income);
    const mine = (await alice.buildings()).buildings.find((b) => b.buildingType === 'mine');
    expect(mine?.production?.stored).toBe(120);

    // Back in the game, the next full hour brings in the rest.
    await setPresence(t.ctx, worldId, alice.id, true);
    t.clock.advanceHours(1);
    await runWorker(t, worldId);
    expect(await ironIn(alice, hut)).toBeGreaterThanOrEqual(155 + 120);
  });

  describe('and collect-all', () => {
    let hut: string;
    /** A mine beside a hut and one without a store, each with 30 iron. */
    beforeEach(async () => {
      hut = await collectorAt(t, alice, 2, 2);
      await alice.mustBuild(mineAt(2, 0));
      await alice.mustBuild(mineAt(25, 0));
      await stopCollections(t);
      t.clock.advanceHours(5);
    });
    const change = (set: Partial<typeof buildings.$inferInsert>) =>
      t.edit((db) => db.update(buildings).set(set).where(eq(buildings.id, hut)));

    it('delivers at once, and brings the rest to the main inventory', async () => {
      const { iron = 0 } = await alice.balances();
      expect(await collectAll(alice)).toMatchObject({
        collected: { iron: 30 },
        delivered: { iron: 30 },
        leftBehind: {},
        undelivered: {},
      });
      expect(await ironIn(alice, hut)).toBe(30);
      expect((await alice.balances()).iron).toBe(iron + 30);
      expect(await collectAll(alice)).toMatchObject({ collected: {}, delivered: {} });
      expect(await collectAll(bob)).toMatchObject({ collected: {}, delivered: {} });
    });

    it('leaves what a store has no room for', async () => {
      await change({ itemLimits: { iron: 20 } });
      expect(await collectAll(alice)).toMatchObject({
        collected: { iron: 30 },
        delivered: { iron: 20 },
        undelivered: { iron: 10 },
      });
    });

    it('does not count a damaged store', async () => {
      await change({ damagedAt: t.clock.now(), health: 1 });
      expect(await collectAll(alice)).toMatchObject({ collected: { iron: 60 }, delivered: {} });
    });
  });
});

describe('game clock administration', () => {
  it('speeds construction up without rescheduling, and pauses the world', async () => {
    await makeAdmin(bob);
    const { building } = await alice.mustBuild(mineAt(2, 0)); // 2 game hours
    t.clock.advanceHours(1);
    const res = await bob.request('PUT', '/api/admin/clock', { speedMultiplier: 60 });
    expect(res.json().gameTime).toBe('2030-01-01T01:00:00.000Z');
    t.clock.advanceHours(1 / 60);
    await runWorker(t, worldId);
    const status = async () =>
      (await alice.request('GET', `/api/buildings/${building.id}`)).json().building.status;
    expect(await status()).toBe('active');

    await bob.request('PUT', '/api/admin/clock', { paused: true });
    t.clock.advanceHours(100);
    expect((await collect(alice, building.id)).json().collected).toEqual({});
  });

  it('remembers every change, so that events keep their real dates', async () => {
    await makeAdmin(bob);
    const start = t.clock.now().getTime();
    const clock = (change: object) => bob.request('PUT', '/api/admin/clock', change);
    t.clock.advanceHours(1);
    await clock({ speedMultiplier: 60 });
    t.clock.advanceHours(1);
    await alice.mustBuild(mineAt(2, 0));
    const builtAt = t.clock.now().getTime();
    t.clock.advanceHours(1);
    await clock({ paused: true });
    t.clock.advanceHours(5);
    await clock({ paused: false, speedMultiplier: 10 });

    const { points, speedMultiplier } = (
      await alice.request('GET', '/api/world/timeline')
    ).json<ClockTimeline>();
    expect(speedMultiplier).toBe(10);
    const hour = 3_600_000;
    expect(points.map((p) => Date.parse(p.realTime) - start)).toEqual(
      [0, 1, 3, 8].map((h) => h * hour),
    );
    expect(points.map((p) => Date.parse(p.gameTime) - start)).toEqual(
      [0, 1, 121, 121].map((h) => h * hour),
    );
    const timeline = {
      points: points.map((p) => ({
        realTime: Date.parse(p.realTime),
        gameTime: Date.parse(p.gameTime),
      })),
      speedMultiplier,
    };
    const history = (await alice.request('GET', '/api/assets/transactions')).json();
    const [latest] = (history as TransactionsResponse).transactions;
    expect(latest?.type).toBe('CONSTRUCTION');
    expect(realTimeAt(timeline, Date.parse(latest!.gameTime))).toBeCloseTo(builtAt, 0);
  });

  it('is for administrators only, and validates input', async () => {
    expect((await alice.request('GET', '/api/admin/clock')).statusCode).toBe(403);
    expect((await alice.request('PUT', '/api/admin/clock', { paused: true })).statusCode).toBe(403);
    const adjust = { playerId: alice.id, assets: { gold: 1000 }, reason: 'please' };
    expect((await alice.request('POST', '/api/admin/assets/adjust', adjust)).statusCode).toBe(403);

    await makeAdmin(bob);
    expect((await bob.request('PUT', '/api/admin/clock', {})).statusCode).toBe(400);
    expect((await bob.request('PUT', '/api/admin/clock', { speedMultiplier: 0 })).statusCode).toBe(
      400,
    );
    const noReason = { ...adjust, reason: '' };
    expect((await bob.request('POST', '/api/admin/assets/adjust', noReason)).statusCode).toBe(400);
    const unique = { ...adjust, assets: { mine: 1 } };
    expect(code(await bob.request('POST', '/api/admin/assets/adjust', unique))).toBe(
      'UNKNOWN_ASSET',
    );
  });
});

describe('ledger', () => {
  it('lists the player history newest first, in pages', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    t.clock.advanceHours(4);
    await collect(alice, building.id); // Routine, so not in the history.
    await makeAdmin(bob);
    const gift = { playerId: alice.id, assets: { iron: 7 }, reason: 'a gift' };
    await bob.request('POST', '/api/admin/assets/adjust', gift);
    const page = async (query: string) =>
      (await alice.request('GET', `/api/assets/transactions${query}`)).json<TransactionsResponse>();
    const first = await page('?limit=2');
    expect(first.transactions.map((x) => [x.type, x.changes])).toEqual([
      ['ADMIN_ADJUSTMENT', { iron: 7 }],
      ['CONSTRUCTION', { wood: -60, iron: -20, mine: 1 }],
    ]);
    const second = await page(`?limit=2&cursor=${first.nextCursor}`);
    expect(second.transactions.map((x) => x.type)).toEqual(['GRANT']);
    expect(second.nextCursor).toBeNull();
  });

  it('is append-only and cannot go negative, even with direct SQL', async () => {
    await alice.mustBuild(mineAt(2, 0));
    const { db } = t.ctx;
    const rejected = async (query: PromiseLike<unknown>, message: RegExp) => {
      const error = await Promise.resolve(query).then(
        () => null,
        (e: Error) => e,
      );
      expect(String(error?.cause ?? error)).toMatch(message);
    };
    await rejected(db.execute(sql`delete from asset_journal_entries`), /append-only/);
    await rejected(
      db.execute(sql`update asset_transactions set description = 'edited'`),
      /append-only/,
    );
    await rejected(db.update(assetBalances).set({ quantity: -1 }), /asset_balances_not_negative/);
  });

  it('the audit notices tampering', async () => {
    const accountId = await ensurePlayerAccount(t.ctx, { id: worldId }, alice.id);
    const set = (quantity: number) =>
      t.ctx.db
        .update(assetBalances)
        .set({ quantity })
        .where(
          sql`${assetBalances.accountId} = ${accountId} and ${assetBalances.assetDefinitionId} = 'gold'`,
        );
    await set(9999);
    expect(await verifyLedger(t.ctx.db)).toEqual([
      expect.stringMatching(/hold 9999 gold but 50 should be there/),
    ]);
    await set(50);
  });

  it('adds up what goes on all the time, by day and by what it was for', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    for (const _ of [1, 2]) {
      t.clock.advanceHours(3);
      await collect(alice, building.id);
    }
    const { days } = (await alice.request('GET', '/api/assets/totals')).json<GoodsTotalsResponse>();
    expect(days).toHaveLength(1);
    expect(days[0]?.flows).toContainEqual({
      type: 'COLLECTION',
      assetId: 'iron',
      gained: 40,
      lost: 0,
    });
    expect(days[0]?.flows).toContainEqual({
      type: 'CONSTRUCTION',
      assetId: 'wood',
      gained: 0,
      lost: 60,
    });
  });

  it('forgets what players could read after a month, but never the journal', async () => {
    await alice.mustBuild(mineAt(2, 0));
    await makeAdmin(bob);
    const gift = { playerId: alice.id, assets: { iron: 7 }, reason: 'a gift' };
    await bob.request('POST', '/api/admin/assets/adjust', gift);
    const history = async () =>
      (await alice.request('GET', '/api/assets/transactions'))
        .json<TransactionsResponse>()
        .transactions.map((x) => [x.type, x.changes]);
    const inDays = (n: number) => ({
      ...t.ctx,
      wallClock: { now: () => new Date(Date.now() + n * 86_400_000) },
    });
    expect(await purgeMovements(inDays(29))).toBe(0);
    expect(await purgeMovements(inDays(31))).toBeGreaterThan(0);
    expect(await history()).toEqual([['CONSTRUCTION', { mine: 1 }]]);
  });

  it('prevents replacing a world people have played in', async () => {
    await alice.balances();
    await expect(
      importWorldMap(t.ctx.db, t.ctx.definitions, {
        key: GAME_WORLD_KEY,
        name: 'Again',
        map: GAME_MAP,
        replace: true,
      }),
    ).rejects.toBeInstanceOf(WorldInUseError);
  });
});

describe('shared view of the world', () => {
  it('shows every player the same buildings, on the map and on the tile', async () => {
    const { building } = await alice.mustBuild(mineAt(2, 0));
    const list = async (p: TestPlayer, query = '') =>
      (await p.request('GET', `/api/world/buildings${query}`)).json().buildings;
    expect(await list(bob)).toEqual(await list(alice));
    expect(await list(bob)).toEqual([
      expect.objectContaining({ id: building.id, ownerName: 'Alice', x: 2, y: 0 }),
    ]);
    expect(await list(bob, '?x=10&y=10&width=5&height=5')).toEqual([]);
    expect(await list(bob, `?owner=${alice.id}`)).toHaveLength(1);
    expect(await list(bob, `?owner=${bob.id}`)).toEqual([]);
    expect((await bob.request('GET', '/api/world/tiles/2/0')).json().building.id).toBe(building.id);
    expect((await bob.request('GET', '/api/world/tiles/9/9')).json().building).toBeNull();
  });
});
