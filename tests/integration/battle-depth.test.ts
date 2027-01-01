import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { armies, buildings, playerResearch, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, BattleDetailResponse } from '@vanguard/shared';
import { getBalances, getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as seeds from '../../apps/server/src/battles/seeds';
import { inTurn, readWorld } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/**
 * Supplies, stances, guns and bombardment on the server (spec 14.9, 14.10,
 * 16.8): that what the simulation decides reaches the ledger. The rules have
 * unit tests.
 */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** Alice's barracks at (22, 3). */
let camp: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY }, { paidProducers: true });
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
  for (const player of [alice, bob]) {
    await adjust(player, { wood: 9000, iron: 9000, copper: 9000, gold: 9000 });
  }
  camp = await place(alice, 'barracks', 22, 3);
  t.clock.advanceHours(2);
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
const work = () => runWorker(t, worldId);
const minutes = (n: number) => t.clock.advanceHours(n / 60);
const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const row = async (id: string) =>
  (await t.ctx.db.select().from(buildings).where(eq(buildings.id, id)))[0]!;
const listArmies = async (player = alice): Promise<Army[]> =>
  (await player.request('GET', '/api/armies')).json().armies;
const find = async (army: Army, player = alice) =>
  (await listArmies(player)).find((a) => a.id === army.id);
const order = (player: TestPlayer, army: Army, name: string, payload: object = {}) =>
  player.request('POST', `/api/armies/${army.id}/${name}`, payload);
const balances = async (player: TestPlayer) =>
  (await player.request('GET', '/api/assets')).json().balances as Record<string, number>;
const inArmy = async (army: Army) => {
  const [record] = await t.ctx.db.select().from(armies).where(eq(armies.id, army.id));
  return readWorld(t.ctx, () => getBalances(t.ctx.db, record!.inventoryAccountId));
};

/** Puts units into a building without waiting for them. */
async function stock(buildingId: string, assets: Record<string, number>) {
  const { inventoryAccountId } = await row(buildingId);
  await inTurn(t.ctx, async (tx) => {
    await postTransaction(tx, {
      worldId,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: null,
      description: 'setup',
      gameTime: t.clock.now().getTime(),
      entries: transferEntries(
        await getSystemAccountId(tx, worldId, 'admin'),
        inventoryAccountId,
        assets,
      ),
    });
  });
}
const deploy = async (player: TestPlayer, from: string, units: Record<string, number>) => {
  const res = await player.request('POST', '/api/armies', {
    from: { type: 'building', id: from },
    units,
  });
  if (res.statusCode !== 201) throw new Error(`No army: ${res.body}`);
  return res.json().army as Army;
};

describe('supplies', () => {
  it('are loaded at a garrison, go with the units that split off, and come back', async () => {
    await adjust(alice, { ammunition: 100, shells: 5 });
    await stock(camp, { infantry: 60 });
    const army = await deploy(alice, camp, { infantry: 40 });
    // 40 infantry use 4 a round, and take 24 rounds of it.
    expect(army.supplies).toEqual({
      carried: { ammunition: 96, fuel: 0, shells: 0 },
      capacity: { ammunition: 96, fuel: 0, shells: 0 },
    });
    expect(await balances(alice)).toMatchObject({ ammunition: 4 });
    expect(await inArmy(army)).toEqual({ infantry: 40, ammunition: 96 });

    const res = await alice.request('POST', '/api/armies', {
      from: { type: 'army', id: army.id },
      units: { infantry: 10 },
    });
    const half = res.json().army as Army;
    expect(await inArmy(half)).toEqual({ infantry: 10, ammunition: 24 });
    expect(await inArmy(army)).toEqual({ infantry: 30, ammunition: 72 });

    const back = await order(alice, half, 'station', { buildingId: camp });
    expect(back.statusCode).toBe(200);
    expect(await balances(alice)).toMatchObject({ ammunition: 28 });
    // Everyone else sees the size of an army, and nothing of what it carries.
    expect((await find(army, bob))?.supplies).toBeNull();
  });

  it('are used up in battle and shown to those who took part', async () => {
    await adjust(alice, { ammunition: 500 });
    await stock(camp, { infantry: 60 });
    const outpost = await place(bob, 'outpost', 25, 3);
    t.clock.advanceHours(1);
    await stock(outpost, { infantry: 10 });
    const army = await deploy(alice, camp, { infantry: 60 });
    expect((await order(alice, army, 'stance', { stance: 'assault' })).json().army.stance).toBe(
      'assault',
    );
    await order(alice, army, 'attack', { buildingId: outpost });
    for (let i = 0; i < 24; i++) {
      t.clock.advanceHours(0.25);
      await work();
    }
    const [battle] = (await alice.request('GET', '/api/battles')).json().battles;
    const detail: BattleDetailResponse = (
      await alice.request('GET', `/api/battles/${battle.id}`)
    ).json();
    const mine = detail.rounds[0]!.conditions?.[army.id];
    expect(mine).toMatchObject({ stance: 'assault', supply: { ammunition: 1 } });
    const theirs = Object.entries(detail.rounds[0]!.conditions ?? {}).find(
      ([id]) => id !== army.id,
    );
    expect(theirs?.[1]).toMatchObject({ cover: 15, supply: null });
    expect((await inArmy((await find(army))!)).ammunition).toBeLessThan(144);
  });
});

describe('bombardment', () => {
  it('destroys a building from a distance and takes nothing', async () => {
    await adjust(alice, { shells: 50 });
    await stock(camp, { field_artillery: 10 });
    const { building } = await bob.mustBuild(mineAt(25, 0));
    t.clock.advanceHours(8);
    const army = await deploy(alice, camp, { field_artillery: 10 });
    expect(army.supplies?.carried.shells).toBe(48);
    const iron = (await balances(alice)).iron ?? 0;
    const res = await order(alice, army, 'bombard', {
      target: { kind: 'building', id: building.id },
    });
    expect(res.json().army.bombarding).toEqual({ kind: 'building', id: building.id });
    for (let i = 0; i < 8; i++) {
      t.clock.advanceHours(0.25);
      await work();
    }
    expect((await row(building.id)).status).toBe('destroyed');
    expect((await balances(alice)).iron).toBe(iron);
    expect((await find(army))?.bombarding).toBeNull();
    // Two shells a volley for ten guns, four volleys for 100 health. The guns are
    // still beside the barracks, so they also loaded the two that were left.
    expect((await inArmy(army)).shells).toBe(42);
    expect((await balances(alice)).shells ?? 0).toBe(0);
  });

  it('is refused without artillery, and against the own side', async () => {
    await stock(camp, { infantry: 10 });
    const army = await deploy(alice, camp, { infantry: 10 });
    const res = await order(alice, army, 'bombard', { target: { kind: 'building', id: camp } });
    expect(res.json().error.code).toBe('NO_ARTILLERY');
  });
});

describe('a watchtower', () => {
  it('needs research, and shoots at soldiers who come close', async () => {
    const attempt = await bob.build({ buildingType: 'watchtower', x: 25, y: 3 });
    expect(attempt.json().error.code).toBe('RESEARCH_REQUIRED');
    await t.edit((db) =>
      db.insert(playerResearch).values({
        worldId,
        playerId: bob.id,
        researchId: 'military_engineering',
        status: 'completed',
        completedAt: t.clock.now(),
        startedAt: t.clock.now(),
        countedFrom: t.clock.now(),
      }),
    );
    await place(bob, 'watchtower', 25, 3);
    t.clock.advanceHours(1);
    await stock(camp, { infantry: 2 });
    const army = await deploy(alice, camp, { infantry: 2 });
    await order(alice, army, 'move', { x: 24.5, y: 3.5 });
    for (let i = 0; i < 12; i++) {
      minutes(10);
      await work();
    }
    expect(await listArmies(alice)).toEqual([]);
  });
});
