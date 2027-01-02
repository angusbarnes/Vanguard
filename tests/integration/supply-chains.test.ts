import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, ConvoyListResponse, ConvoySchedule, OwnedBuilding } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { destroyBuilding } from '../../apps/server/src/buildings/destruction';
import { loadBuildings } from '../../apps/server/src/buildings/records';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  collectorAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Goods that move by themselves (spec 8.14 to 8.16). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** At (4, 8) and (20, 8). */
let west: string;
let east: string;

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
    await player.balances(); // Joins the world.
    const assets = { wood: 15_000, iron: 15_000, copper: 5000, gold: 2000 };
    const res = await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets,
      reason: 'setup',
    });
    expect(res.statusCode).toBe(200);
  }
  await alice.mustBuild(capitalAt(5, 3));
  west = await place('warehouse', 4, 8);
  east = await place('warehouse', 20, 8);
  await pass(3);
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

/** What a capital brings in by itself is never more than this here. */
const CAPITAL_INCOME = 15;

/** In steps of an hour, as the server would. */
async function pass(hours: number) {
  for (let left = hours; left > 0; left--) {
    t.clock.advanceHours(Math.min(1, left));
    await runWorker(t, worldId);
  }
}
const place = async (buildingType: string, x: number, y: number, player = alice) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const find = async (id: string): Promise<OwnedBuilding> =>
  (await alice.buildings()).buildings.find((b) => b.id === id)!;
const contents = async (id: string) => (await find(id)).contents;
const post = (id: string, what: string, payload: object) =>
  alice.request('POST', `/api/buildings/${id}/${what}`, payload);
async function must(response: ReturnType<TestPlayer['request']>) {
  const res = await response;
  if (res.statusCode >= 300) throw new Error(res.body);
  return res;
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
const destroy = (id: string) =>
  inTurn(t.ctx, async (tx) => {
    const [record] = await loadBuildings(tx, { id });
    await destroyBuilding(t.ctx, tx, record!, {
      at: t.clock.now().getTime(),
      playerId: bob.id,
      captured: {},
      armyAccountId: (await bob.assets()).accountId,
      loot: false,
      description: 'test',
    });
  });

const plan = (more: object = {}) => ({
  fromBuildingId: west,
  toBuildingId: east,
  goods: { iron: { amount: 100, keep: 0 } },
  intervalMinutes: 60,
  ...more,
});
const schedule = async (more: object = {}): Promise<ConvoySchedule> =>
  (await must(alice.request('POST', '/api/convoys/schedules', plan(more)))).json().schedule;
const list = async (): Promise<ConvoyListResponse> =>
  (await alice.request('GET', '/api/convoys')).json();

it('runs from the mines to a distant factory without anybody touching it', async () => {
  const mines = [
    (await alice.mustBuild(mineAt(2, 0))).building.id,
    (await alice.mustBuild(mineAt(3, 0, 'copper'))).building.id,
  ];
  const factory = await place('factory', 22, 8);
  await pass(4);
  for (const mine of mines) await must(post(mine, 'links', { deliverToId: west }));
  await must(post(factory, 'links', { deliverToId: east, drawFromId: east }));
  await must(post(factory, 'recipe', { recipeId: 'ammunition' }));
  await schedule({ goods: { iron: { amount: 500, keep: 0 }, copper: { amount: 500, keep: 0 } } });
  // Nothing of it goes through the main inventory.
  const { iron } = await alice.balances();
  await pass(24);
  expect((await contents(east))['ammunition']).toBeGreaterThan(0);
  expect((await alice.balances()).iron! - iron!).toBeLessThan(CAPITAL_INCOME);
  expect(await list()).toMatchObject({ schedules: [{ lastOutcome: expect.any(String) }] });
});

describe('links', () => {
  let mine: string;
  beforeEach(async () => {
    mine = (await alice.mustBuild(mineAt(2, 0))).building.id;
    await pass(2);
  });

  it('win over warehouses nearby, and leave goods waiting when the store is full', async () => {
    const hut = await collectorAt(t, alice, 2, 2);
    await must(post(mine, 'links', { deliverToId: west }));
    const { iron } = await alice.balances();
    await pass(2);
    const arrived = (await contents(west))['iron']!;
    expect(arrived).toBeGreaterThan(0);
    await must(post(west, 'logistics', { itemLimits: { iron: arrived } }));
    await pass(3);
    expect((await contents(west))['iron']).toBe(arrived);
    expect(await contents(hut)).toEqual({});
    await must(post(mine, 'links', { deliverToId: null }));
    await pass(1);
    expect((await contents(hut))['iron']).toBeGreaterThan(0);
    expect((await alice.balances()).iron! - iron!).toBeLessThan(CAPITAL_INCOME);
  });

  it('are refused to stores out of range, of others, or for nothing', async () => {
    expect(code(await post(mine, 'links', { deliverToId: east }))).toBe('STORE_TOO_FAR');
    expect(code(await post(mine, 'links', { drawFromId: west }))).toBe('NOTHING_TO_LINK');
    expect(code(await post(mine, 'links', { deliverToId: mine }))).toBe('NOT_A_WAREHOUSE');
    const theirs = await place('warehouse', 26, 16, bob);
    expect(code(await post(mine, 'links', { deliverToId: theirs }))).toBe('STORE_NOT_FOUND');
  });

  it('end with their store, like its schedules', async () => {
    await must(post(mine, 'links', { deliverToId: west }));
    await schedule();
    await destroy(west);
    expect((await find(mine)).deliverToId).toBeNull();
    expect((await list()).schedules).toEqual([]);
    const hut = await collectorAt(t, alice, 2, 2); // Automatic again.
    await pass(2);
    expect((await contents(hut))['iron']).toBeGreaterThan(0);
  });

  it('draw from one store alone', async () => {
    const factory = await place('factory', 6, 6);
    await pass(5);
    await must(post(factory, 'links', { drawFromId: west }));
    // The main inventory has plenty.
    await must(post(factory, 'recipe', { recipeId: 'ammunition' }));
    await pass(2);
    expect((await find(factory)).contents).toEqual({});
    await fill(west, { iron: 50, copper: 50 });
    await pass(2);
    expect((await contents(west))['iron'] ?? 0).toBeLessThan(50);
  });
});

describe('a limit for an item', () => {
  it('counts for whatever is brought, with what is on its way', async () => {
    await must(post(west, 'logistics', { itemLimits: { wood: 100 } }));
    await must(post(west, 'stock', { direction: 'in', goods: { wood: 60, iron: 500 } }));
    const more = await post(west, 'stock', { direction: 'in', goods: { wood: 41 } });
    expect(code(more)).toBe('ITEM_LIMIT_REACHED');
    await must(post(east, 'logistics', { itemLimits: { wood: 50 } }));
    const send = (wood: number) =>
      alice.request('POST', '/api/convoys', {
        fromBuildingId: west,
        toBuildingId: east,
        goods: { wood },
      });
    await must(send(40));
    expect(code(await send(11))).toBe('ITEM_LIMIT_REACHED');
    await must(send(10));
    expect(code(await post(west, 'logistics', { itemLimits: { infantry: 1 } }))).toBe(
      'UNKNOWN_ASSET',
    );
  });
});

describe('scheduled convoys', () => {
  it('leave as often as they should, and never touch the minimum', async () => {
    await fill(west, { iron: 250 });
    // Further apart than the way takes.
    await schedule({ goods: { iron: { amount: 100, keep: 70 } }, intervalMinutes: 240 });
    await pass(1);
    expect(await contents(west)).toEqual({ iron: 150 });
    expect((await list()).convoys).toMatchObject([{ size: 100 }]);
    await pass(5);
    expect(await contents(west)).toEqual({ iron: 70 });
    await pass(6);
    expect(await contents(west)).toEqual({ iron: 70 });
    expect(await contents(east)).toEqual({ iron: 180 });
    expect((await list()).schedules[0]!.lastOutcome).toBe('nothing');
  });

  it('wait for the one before, and for room', async () => {
    await fill(west, { iron: 1000 });
    await must(post(east, 'logistics', { itemLimits: { iron: 150 } }));
    await schedule();
    await pass(2);
    expect((await list()).convoys).toHaveLength(1);
    expect((await list()).schedules[0]!.lastOutcome).toBe('on_the_road');
    await pass(12);
    expect(await contents(east)).toEqual({ iron: 150 });
    expect((await list()).schedules[0]!.lastOutcome).toBe('no_room');
  });

  it('need large stores, and can be paused, changed and ended', async () => {
    const hut = await place('storage_hut', 9, 9);
    await pass(2);
    const create = (more: object) => alice.request('POST', '/api/convoys/schedules', plan(more));
    expect(code(await create({ toBuildingId: hut }))).toBe('NOT_FOR_SCHEDULES');
    expect(code(await create({ toBuildingId: west }))).toBe('SAME_STORE');
    expect(code(await create({ intervalMinutes: 1 }))).toBe('INVALID_INTERVAL');
    expect(code(await create({ goods: { infantry: { amount: 1 } } }))).toBe('UNKNOWN_ASSET');

    await fill(west, { iron: 1000 });
    const made = await schedule({ paused: true });
    await pass(3);
    expect(await contents(west)).toEqual({ iron: 1000 });
    const url = `/api/convoys/schedules/${made.id}`;
    expect(code(await bob.request('PUT', url, plan()))).toBe('SCHEDULE_NOT_FOUND');
    await must(alice.request('PUT', url, plan({ goods: { iron: { amount: 7, keep: 0 } } })));
    await pass(1);
    expect(await contents(west)).toEqual({ iron: 993 });
    // What is on the road arrives all the same.
    await must(alice.request('DELETE', url));
    expect((await list()).schedules).toEqual([]);
    await pass(5);
    expect(await contents(east)).toEqual({ iron: 7 });
  });

  it('count for the limit, which research can raise', async () => {
    const { maxPerPlayer } = t.ctx.definitions.config.convoy;
    await fill(west, { iron: 1000 });
    for (let i = 0; i < maxPerPlayer; i++) await schedule({ paused: true });
    expect((await list()).limit).toBe(maxPerPlayer);
    const send = () =>
      alice.request('POST', '/api/convoys', {
        fromBuildingId: west,
        toBuildingId: east,
        goods: { iron: 1 },
      });
    expect(code(await send())).toBe('CONVOY_LIMIT_REACHED');
    expect(code(await alice.request('POST', '/api/convoys/schedules', plan()))).toBe(
      'CONVOY_LIMIT_REACHED',
    );
    const study = [...t.ctx.definitions.research.values()].find((r) => r.convoyLimit)!;
    const { playerResearch } = await import('@vanguard/db');
    await t.edit((db) =>
      db.insert(playerResearch).values({
        worldId,
        playerId: alice.id,
        researchId: study.id,
        status: 'completed',
        startedAt: t.clock.now(),
        countedFrom: t.clock.now(),
        completedAt: t.clock.now(),
      }),
    );
    expect((await list()).limit).toBe(maxPerPlayer + study.convoyLimit!);
    await must(send());
  });
});

describe('an escort', () => {
  /** Beside the western warehouse. */
  async function guard(): Promise<Army> {
    const camp = await place('barracks', 4, 9);
    await pass(3);
    await fill(camp, { cavalry: 30 });
    const from = { type: 'building', id: camp };
    const res = await must(alice.request('POST', '/api/armies', { from, units: { cavalry: 30 } }));
    await fill(west, { iron: 1000 });
    const { army } = res.json();
    await alice.request('POST', `/api/armies/${army.id}/move`, { x: 4, y: 8 });
    await pass(1);
    return army;
  }
  const armies = async (): Promise<Army[]> =>
    (await alice.request('GET', '/api/armies')).json().armies;

  it('leaves with a convoy, and arrives with it', async () => {
    const army = await guard();
    const sent = await must(
      alice.request('POST', '/api/convoys', {
        fromBuildingId: west,
        toBuildingId: east,
        goods: { iron: 10 },
        escortArmyId: army.id,
      }),
    );
    const { convoy } = sent.json();
    expect((await armies())[0]).toMatchObject({
      escortingConvoyId: convoy.id,
      arrivalAt: convoy.arrivalAt,
    });
    await pass(12);
    expect(await contents(east)).toEqual({ iron: 10 });
    expect((await armies())[0]!.escortingConvoyId).toBeNull();
    const again = await alice.request('POST', '/api/convoys', {
      fromBuildingId: west,
      toBuildingId: east,
      goods: { iron: 10 },
      escortArmyId: army.id,
    });
    expect(code(again)).toBe('ESCORT_NOT_READY');
  });

  it('of a schedule comes back for the next one', async () => {
    const army = await guard();
    await schedule({ escortArmyId: army.id });
    const other = await alice.request('POST', '/api/convoys/schedules', {
      ...plan(),
      escortArmyId: army.id,
    });
    expect(code(other)).toBe('ESCORT_TAKEN');
    const outcomes = new Set<string | null>();
    for (let i = 0; i < 24; i++) {
      await pass(1);
      outcomes.add((await list()).schedules[0]!.lastOutcome);
    }
    expect([...outcomes].sort()).toEqual(['awaiting_escort', 'on_the_road', 'sent']);
    expect((await contents(east))['iron']).toBeGreaterThanOrEqual(200);
  });
});

it('destroys what is sent to a recovery centre, and finds coins in it', async () => {
  const tip = await place('recovery_centre', 7, 4);
  const { recycles } = t.ctx.definitions.buildings.get('recovery_centre')!;
  await pass(4);
  const amount = recycles!.perHour * 2;
  await must(post(tip, 'stock', { direction: 'in', goods: { wood: amount } }));
  const coins = await alice.coins();
  await pass(1);
  expect((await contents(tip))['wood']).toBe(amount - recycles!.perHour);
  await pass(2);
  expect(await contents(tip)).toEqual({});
  expect(await alice.coins()).toBeGreaterThan(coins);
});
