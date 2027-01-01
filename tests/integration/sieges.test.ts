import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { armies, assetTransactions, buildings, players, productionJobs } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, OwnedBuilding, ResearchResponse } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { foreignArmyName } from '../../apps/server/src/armies/records';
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

/** Attacks on buildings, damage, repair, guards and stationing (Milestone 7). The rules have unit tests. */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** Alice's barracks at (22, 3), with 60 infantry in the beginning. */
let camp: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY }, { paidProducers: true });
});
afterAll(async () => {
  await t.close();
});
beforeEach(setUp);
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

async function setUp() {
  vi.spyOn(seeds, 'newBattleSeed').mockReturnValue(2);
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  for (const player of [alice, bob]) {
    const res = await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets: { wood: 9000, iron: 9000, copper: 9000, gold: 9000 },
      reason: 'setup',
    });
    expect(res.statusCode).toBe(200);
  }
  camp = await place(alice, 'barracks', 22, 3);
  t.clock.advanceHours(2);
  await stock(camp, { infantry: 60 });
}

const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const work = () => runWorker(t, worldId);
const minutes = (n: number) => t.clock.advanceHours(n / 60);
const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const view = async (id: string, player = bob): Promise<OwnedBuilding> =>
  (await player.request('GET', `/api/buildings/${id}`)).json().building;
const row = async (id: string) =>
  (await t.ctx.db.select().from(buildings).where(eq(buildings.id, id)))[0]!;
const listArmies = async (player = alice): Promise<Army[]> =>
  (await player.request('GET', '/api/armies')).json().armies;
const find = async (army: Army, player = alice) =>
  (await listArmies(player)).find((a) => a.id === army.id);
const order = (player: TestPlayer, army: Army, name: string, payload: object = {}) =>
  player.request('POST', `/api/armies/${army.id}/${name}`, payload);
const repair = (id: string, player = bob) => player.request('POST', `/api/buildings/${id}/repair`);
/** Orders repairs and waits until they are done. */
async function repairNow(id: string) {
  expect((await repair(id)).statusCode).toBe(200);
  minutes(20);
  await work();
}
const setDefensive = (id: string, defensive: boolean, player = bob) =>
  player.request('POST', `/api/buildings/${id}/defensive`, { defensive });

/** Puts assets into a building without waiting for them. */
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
async function deploy(player: TestPlayer, from: string, units: Record<string, number>) {
  const res = await player.request('POST', '/api/armies', {
    from: { type: 'building', id: from },
    units,
  });
  if (res.statusCode !== 201) throw new Error(`No army: ${res.body}`);
  return res.json().army as Army;
}
/** Sends Alice's infantry against a building, and waits until it is there. */
async function besiege(
  buildingId: string,
  infantry = 40,
  units: Record<string, number> = { infantry },
): Promise<Army> {
  const army = await deploy(alice, camp, units);
  const res = await order(alice, army, 'attack', { buildingId });
  expect(res.statusCode).toBe(200);
  const { arrivalAt } = res.json().army as Army;
  t.clock.advanceHours((Date.parse(arrivalAt) - t.clock.now().getTime()) / 3_600_000);
  await work();
  return army;
}

describe('a siege', () => {
  it('damages a mine, which stops, is repaired, and carries on without loss', async () => {
    const { building } = await bob.mustBuild(mineAt(25, 0));
    t.clock.advanceHours(5);
    const notify = vi.spyOn(publish, 'publishToPlayer');
    const army = await besiege(building.id);
    const arrived = t.clock.now().getTime();
    expect(await find(army)).toMatchObject({
      target: { buildingId: building.id, order: 'attack' },
      attackingBuildingId: building.id,
    });
    // Its orders are private, but everyone sees what it is doing.
    expect(await find(army, bob)).toMatchObject({
      target: null,
      attackingBuildingId: building.id,
    });
    expect(code(await repair(building.id))).toBe('NOT_DAMAGED');

    minutes(12);
    await work();
    const damaged = await view(building.id);
    expect(damaged).toMatchObject({
      health: 80,
      damagedAt: new Date(arrived + 5 * 60_000).toISOString(),
    });
    expect(code(await repair(building.id))).toBe('UNDER_SIEGE');
    expect(code(await repair(building.id, alice))).toBe('BUILDING_NOT_FOUND');

    expect((await order(alice, army, 'stop')).statusCode).toBe(200);
    expect(await find(army)).toMatchObject({ target: null, attackingBuildingId: null });
    t.clock.advanceHours(3);
    await work();
    const waiting = await view(building.id);
    expect(waiting).toMatchObject({ health: 80, contents: damaged.contents });

    const before = await bob.balances();
    const [first, second] = await Promise.all([repair(building.id), repair(building.id)]);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);
    const after = await bob.balances();
    // 20% of 60 wood and 20 iron, times 0.8, rounded up.
    expect((before.wood ?? 0) - (after.wood ?? 0)).toBe(10);
    expect((before.iron ?? 0) - (after.iron ?? 0)).toBe(4);
    expect(code([first, second].find((r) => r.statusCode === 409)!)).toBe('REPAIR_ORDERED');
    minutes(19);
    await work();
    expect(await view(building.id)).toMatchObject({ health: 80, contents: damaged.contents });
    minutes(1);
    await work();
    expect(await view(building.id)).toMatchObject({
      health: 100,
      damagedAt: null,
      repairStartedAt: null,
      contents: damaged.contents,
    });

    // It has worked from completion to the first hit, and one more hour: whole units only.
    t.clock.advanceHours(1);
    const hours = (arrived + 5 * 60_000 - Date.parse(building.constructionCompletesAt)) / 3_600_000;
    expect((await view(building.id)).contents).toEqual({ iron: Math.floor((hours + 1) * 10) });

    const messages = notify.mock.calls.map(([, , , payload]) => JSON.stringify(payload)).join();
    expect(messages).toContain(`${foreignArmyName(army)} is attacking your Mine (25, 0).`);
    expect(messages).toContain(`${army.name} is attacking Bob's Mine (25, 0).`);
    expect(messages).not.toContain('arrived at');
  });

  it('destroys a building, and half of its contents go to the attacker', async () => {
    const { building } = await bob.mustBuild(mineAt(25, 0));
    t.clock.advanceHours(5);
    const before = await alice.balances();
    const army = await besiege(building.id);
    minutes(50);
    await work();
    const fallen = await row(building.id);
    expect(fallen).toMatchObject({ status: 'destroyed', health: 0, destroyedByPlayerId: alice.id });
    expect(await find(army)).toMatchObject({ target: null, attackingBuildingId: null, size: 40 });
    const stored = Math.floor(
      ((fallen.damagedAt!.getTime() - fallen.constructionCompletesAt.getTime()) / 3_600_000) * 10,
    );
    const loot = ((await alice.balances()).iron ?? 0) - (before.iron ?? 0);
    expect(stored).toBeGreaterThan(25);
    expect(loot).toBe(Math.floor(stored / 2));
    expect((await bob.buildings()).buildings).toEqual([]);
    expect((await bob.assets()).balances.mine).toBeUndefined();
    expect((await bob.request('GET', `/api/buildings/${building.id}`)).statusCode).toBe(404);

    // The deposit is free again. The next one is not: only capitals are replaced.
    const wood = (await bob.balances()).wood ?? 0;
    await bob.mustBuild(mineAt(25, 0));
    expect((await bob.balances()).wood).toBe(wood - 60);
  });

  it('ends the same way when the worker was away', async () => {
    const run = async (steps: number) => {
      await setUp();
      const started = t.clock.now().getTime();
      const outpost = await place(bob, 'outpost', 25, 3);
      t.clock.advanceHours(1);
      await stock(outpost, { infantry: 12, iron: 9 });
      const army = await deploy(alice, camp, { infantry: 60 });
      await order(alice, army, 'attack', { buildingId: outpost });
      for (let i = 0; i < steps; i++) {
        t.clock.advanceHours(12 / steps);
        await work();
      }
      const { destroyedAt, damagedAt, status } = await row(outpost);
      const since = (time: Date | null) => time && time.getTime() - started;
      return {
        status,
        damagedAt: since(damagedAt),
        destroyedAt: since(destroyedAt),
        units: (await find(army))?.units,
        iron: (await alice.balances()).iron,
        armies: (await listArmies(bob)).length,
      };
    };
    const late = await run(1);
    expect(late).toMatchObject({ status: 'destroyed', armies: 1 });
    expect(await run(60)).toEqual(late);
  });

  it('interrupts repairs, whose materials go back to the owner', async () => {
    const outpost = await place(bob, 'outpost', 25, 3);
    t.clock.advanceHours(1);
    const army = await besiege(outpost);
    minutes(6);
    await order(alice, army, 'stop');
    const before = await bob.balances();
    expect((await repair(outpost)).statusCode).toBe(200);
    expect((await bob.balances()).wood).toBeLessThan(before.wood!);
    expect((await order(alice, army, 'attack', { buildingId: outpost })).statusCode).toBe(200);
    minutes(12);
    await work();
    expect(await bob.balances()).toEqual(before);
    expect(await view(outpost)).toMatchObject({ health: 120, repairCompletesAt: null });
    expect(code(await repair(outpost))).toBe('UNDER_SIEGE');
    // The event for the end of the repairs finds nothing to do.
    await order(alice, army, 'move', { x: 22, y: 15 });
    minutes(30);
    await work();
    expect(await view(outpost)).toMatchObject({ health: 120 });
  });

  it('finds a building whole if repairs end before the next hit, however late the worker', async () => {
    const outpost = await place(bob, 'outpost', 25, 3);
    t.clock.advanceHours(1);
    const army = await besiege(outpost);
    minutes(6); // One hit.
    await order(alice, army, 'move', { x: 22, y: 3 }); // More than 20 minutes there and back.
    await repair(outpost);
    minutes(12);
    await order(alice, army, 'attack', { buildingId: outpost });
    const { arrivalAt } = (await find(army))!;
    t.clock.advanceHours((Date.parse(arrivalAt) - t.clock.now().getTime()) / 3_600_000);
    minutes(6);
    await work();
    // 150 again after the repairs, and one more hit.
    expect(await view(outpost)).toMatchObject({ health: 140, repairCompletesAt: null });
  });

  it('frees the builder of an unfinished building, for the next one that waits', async () => {
    const target = await place(bob, 'university', 25, 3); // 4 hours, like the others.
    for (const x of [4, 5, 6, 7]) await place(bob, 'university', x, 15);
    const waiting = await place(bob, 'university', 8, 15);
    const ordered = await row(waiting);
    expect(ordered.constructionStartedAt).toEqual((await row(target)).constructionCompletesAt);
    await besiege(target, 60);
    t.clock.advanceHours(1.5);
    await work();
    const { status, destroyedAt } = await row(target);
    expect(status).toBe('destroyed');
    const { constructionStartedAt, constructionCompletesAt } = await row(waiting);
    expect(constructionStartedAt).toEqual(destroyedAt);
    expect(constructionCompletesAt.getTime()).toBe(destroyedAt!.getTime() + 4 * 3_600_000);
    // The event for its new end is the one that counts.
    t.clock.advanceHours((constructionCompletesAt.getTime() - t.clock.now().getTime()) / 3_600_000);
    await work();
    expect((await row(waiting)).status).toBe('active');
  });

  describe('of a player whose outposts house a builder', () => {
    let before: typeof t.ctx.definitions;
    beforeEach(() => {
      before = t.ctx.definitions;
      const outpost = { ...before.buildings.get('outpost')!, housesBuilders: 1 };
      const buildings = new Map([...before.buildings, ['outpost', outpost] as const]);
      t.ctx.definitions = { ...before, buildings };
    });
    afterEach(() => {
      t.ctx.definitions = before;
    });
    const startOf = async (id: string) => (await row(id)).constructionStartedAt;
    const endOf = async (id: string) => (await row(id)).constructionCompletesAt;

    it('starts waiting projects when it is finished, and delays them when it is hit', async () => {
      const early: string[] = [];
      for (const x of [4, 5, 6, 7]) {
        early.push(await place(bob, 'university', x, 15));
        minutes(10);
      }
      const outpost = await place(bob, 'outpost', 25, 3);
      const sixth = await place(bob, 'university', 8, 15);
      const seventh = await place(bob, 'university', 9, 15);
      expect(await startOf(sixth)).toEqual(await endOf(outpost));
      expect(await startOf(seventh)).toEqual(await endOf(early[0]!));

      t.clock.advanceHours(1);
      await work();
      expect(await startOf(seventh)).toEqual(await endOf(outpost));
      const eighth = await place(bob, 'university', 10, 15);
      expect(await startOf(eighth)).toEqual(await endOf(early[0]!));

      await besiege(outpost);
      minutes(6);
      await work();
      // Six are at work for five builders, and nobody stops.
      expect(await startOf(seventh)).toEqual(await endOf(outpost));
      expect(await startOf(eighth)).toEqual(await endOf(early[1]!));
    });

    it('gets the builder back with the repairs', async () => {
      const outpost = await place(bob, 'outpost', 25, 3);
      t.clock.advanceHours(1);
      const army = await besiege(outpost);
      minutes(6);
      await order(alice, army, 'move', { x: 22, y: 15 });
      t.clock.advanceHours(1);
      await repair(outpost);
      const { repairCompletesAt } = await row(outpost);
      const ids: string[] = [];
      for (const x of [4, 5, 6, 7, 8, 9]) ids.push(await place(bob, 'university', x, 15));
      expect(await startOf(ids[4]!)).toEqual(repairCompletesAt);
      expect(await startOf(ids[5]!)).toEqual(await endOf(ids[0]!));
      minutes(20);
      await work();
      expect(await startOf(ids[5]!)).toEqual(repairCompletesAt);
    });
  });

  it('takes tanks out of a factory, and loses the job in progress', async () => {
    const factory = await place(bob, 'factory', 25, 3);
    t.clock.advanceHours(4);
    await stock(factory, { tank: 5, fuel: 7, crude_oil: 1 });
    await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: bob.id,
      assets: { crude_oil: 500 },
      reason: 'setup',
    });
    const job = await bob.request('POST', `/api/buildings/${factory}/jobs`, {
      recipeId: 'fuel',
      quantity: 20,
    });
    expect(job.statusCode).toBe(201);
    const fuel = (await alice.balances()).fuel ?? 0;
    const army = await besiege(factory);
    minutes(10);
    expect(
      code(
        await bob.request('POST', `/api/buildings/${factory}/jobs`, {
          recipeId: 'fuel',
          quantity: 1,
        }),
      ),
    ).toBe('BUILDING_DAMAGED');
    minutes(95);
    await work();
    expect((await row(factory)).status).toBe('destroyed');
    expect((await find(army))?.units).toEqual({ infantry: 40, tank: 2 });
    expect((await alice.balances()).fuel).toBe(fuel + 3);
    expect((await t.ctx.db.select().from(productionJobs)).map((j) => j.status)).toEqual(['lost']);
    // Its completion event comes later and finds nothing.
    t.clock.advanceHours(24);
    await work();
  });

  it('is refused for own buildings, weak armies and armies of others', async () => {
    const outpost = await place(bob, 'outpost', 25, 3);
    const own = await deploy(alice, camp, { infantry: 10 });
    const weak = await deploy(alice, camp, { infantry: 3 });
    expect(code(await order(alice, own, 'attack', { buildingId: camp }))).toBe('OWN_BUILDING');
    expect(code(await order(alice, weak, 'attack', { buildingId: outpost }))).toBe('ARMY_TOO_WEAK');
    expect(code(await order(bob, own, 'attack', { buildingId: outpost }))).toBe('ARMY_NOT_FOUND');
    expect(code(await order(alice, own, 'attack', { buildingId: own.id }))).toBe(
      'BUILDING_NOT_FOUND',
    );
  });
});

describe('interrupted work', () => {
  it('delays a job by as long as the building was damaged', async () => {
    const barracks = await place(bob, 'barracks', 25, 3);
    t.clock.advanceHours(2);
    const started = await bob.request('POST', `/api/buildings/${barracks}/jobs`, {
      recipeId: 'infantry',
      quantity: 30,
    });
    const due = Date.parse(started.json().buildings[0].job.completesAt);
    const army = await besiege(barracks);
    minutes(6);
    await order(alice, army, 'move', { x: 22, y: 15 });
    t.clock.advanceHours(10);
    await work();
    expect((await view(barracks)).contents).toEqual({});
    const { damagedAt } = await row(barracks);
    await repairNow(barracks);
    const pause = t.clock.now().getTime() - damagedAt!.getTime();
    expect(Date.parse((await view(barracks)).job!.completesAt)).toBe(due + pause);
    t.clock.advanceHours((due + pause - t.clock.now().getTime()) / 3_600_000);
    await work();
    expect((await view(barracks)).contents).toEqual({ infantry: 30 });
  });

  it('keeps research progress, and lets a second university carry on', async () => {
    const [near] = [await place(bob, 'university', 25, 3), await place(bob, 'university', 5, 15)];
    t.clock.advanceHours(4);
    const research = async () =>
      (await bob.request('GET', '/api/research')).json<ResearchResponse>().project!;
    await bob.request('POST', '/api/research/start', { researchId: 'cavalry_training' });
    const { startedAt, completesAt } = await research();
    const points = ((Date.parse(completesAt!) - Date.parse(startedAt)) / 3_600_000) * 20;
    const army = await besiege(near!);
    minutes(6);
    await order(alice, army, 'move', { x: 22, y: 15 });
    await work();
    const { damagedAt } = await row(near!);
    const before = (damagedAt!.getTime() - Date.parse(startedAt)) / 3_600_000;
    const slower = damagedAt!.getTime() + ((points - before * 20) / 10) * 3_600_000;
    expect(Date.parse((await research()).completesAt!)).toBeCloseTo(slower, -1);

    t.clock.advanceHours(0.25);
    await repairNow(near!);
    const repairedAt = t.clock.now().getTime();
    const missing = points - before * 20 - ((repairedAt - damagedAt!.getTime()) / 3_600_000) * 10;
    expect(Date.parse((await research()).completesAt!)).toBeCloseTo(
      repairedAt + (missing / 20) * 3_600_000,
      -1,
    );
    t.clock.advanceHours(12);
    await work();
    expect((await bob.request('GET', '/api/research')).json().completed).toHaveLength(1);
  });

  it('lets construction go on, and leaves the building damaged', async () => {
    const outpost = await place(bob, 'outpost', 24, 3);
    const army = await besiege(outpost);
    minutes(6);
    await order(alice, army, 'move', { x: 22, y: 15 });
    t.clock.advanceHours(2);
    await work();
    expect(await view(outpost)).toMatchObject({ status: 'active', health: 140 });
  });
});

describe('guards', () => {
  it('come out of an attacked building and go back inside', async () => {
    const outpost = await place(bob, 'outpost', 25, 3);
    t.clock.advanceHours(1);
    await stock(outpost, { infantry: 60 });
    const army = await besiege(outpost, 15);
    const [guards] = (await listArmies(bob)).filter((a) => a.ownerId === bob.id);
    expect(guards).toMatchObject({ units: { infantry: 60 } });
    expect(guards?.name).toMatch(/ Company$/);
    expect((await view(outpost)).contents).toEqual({});
    t.clock.advanceHours(6);
    await work();
    expect(await find(army)).toBeUndefined();
    expect(await listArmies(bob)).toEqual([]);
    const { contents, health } = await view(outpost);
    expect(health).toBe(150);
    expect(contents.infantry).toBeGreaterThan(45);
    const types = (await t.ctx.db.select().from(assetTransactions)).map((x) => x.transactionType);
    expect(types).toContain('ARMY_DEPLOYED');
    const [stored] = await t.ctx.db.select().from(armies).where(eq(armies.id, guards!.id));
    expect(stored).toMatchObject({ status: 'disbanded', targetBuildingId: null });
  });

  it('attack enemies who come close, if the owner wants them to', async () => {
    const outpost = await place(bob, 'outpost', 22, 10);
    t.clock.advanceHours(1);
    await stock(outpost, { infantry: 50 });
    const mine = await bob.mustBuild(mineAt(25, 0));
    expect(code(await setDefensive(mine.building.id, true))).toBe('NO_DEFENSIVE_SETTING');
    expect(code(await setDefensive(outpost, true, alice))).toBe('BUILDING_NOT_FOUND');

    const army = await deploy(alice, camp, { infantry: 10 });
    await order(alice, army, 'move', { x: 22.5, y: 9.5 });
    t.clock.advanceHours(3);
    await work();
    expect(await find(army)).toMatchObject({ size: 10, battleId: null });

    const res = await setDefensive(outpost, true);
    expect(res.json().building).toMatchObject({ defensive: true });
    expect((await find(army))?.battleId).not.toBeNull();
    t.clock.advanceHours(6);
    await work();
    expect(await find(army)).toBeUndefined();
    expect((await view(outpost)).contents.infantry).toBeGreaterThan(40);
    expect((await setDefensive(outpost, false)).json().building.defensive).toBe(false);
  });
});

describe('stationing', () => {
  it('happens on arrival, without anyone being there', async () => {
    const outpost = await place(alice, 'outpost', 22, 12);
    const army = await deploy(alice, camp, { infantry: 20 });
    expect(code(await order(alice, army, 'station', { buildingId: outpost }))).toBe(
      'BUILDING_NOT_READY',
    );
    const { building } = await bob.mustBuild(mineAt(25, 0));
    expect(code(await order(alice, army, 'station', { buildingId: building.id }))).toBe(
      'BUILDING_NOT_FOUND',
    );
    t.clock.advanceHours(1);
    const res = await order(alice, army, 'station', { buildingId: outpost });
    expect(res.json().army.target).toEqual({ buildingId: outpost, order: 'station' });
    t.clock.advanceHours(5);
    await work();
    expect(await listArmies()).toEqual([]);
    expect((await view(outpost, alice)).contents).toEqual({ infantry: 20 });
  });

  it('is immediate for an army that stands there', async () => {
    const army = await deploy(alice, camp, { infantry: 20 });
    const res = await order(alice, army, 'station', { buildingId: camp });
    expect(res.statusCode).toBe(200);
    expect(res.json().army).toBeNull();
    expect((await view(camp, alice)).contents).toEqual({ infantry: 60 });
  });
});

describe('a capital', () => {
  it('works while damaged, opens its land when it falls, and is replaced for free', async () => {
    await stock(camp, { tank: 60 });
    const { building } = await bob.mustBuild(capitalAt(24, 9));
    expect((await bob.buildings()).freeConstructions).toEqual([]);
    await besiege(building.id, 0, { tank: 60 });
    minutes(6);
    await work();
    expect((await view(building.id)).health).toBe(880);
    expect(code(await alice.build({ buildingType: 'outpost', x: 24, y: 12 }))).toBe(
      'PROTECTED_BY_CAPITAL',
    );
    t.clock.advanceHours(3);
    await work();
    expect((await row(building.id)).status).toBe('destroyed');
    expect((await alice.build({ buildingType: 'outpost', x: 24, y: 12 })).statusCode).toBe(201);

    expect((await bob.buildings()).freeConstructions).toEqual(['capital']);
    const before = await bob.balances();
    const again = await bob.mustBuild(capitalAt(5, 15));
    expect(again.building.status).toBe('active');
    expect(await bob.balances()).toEqual({ ...before });
    expect((await bob.buildings()).freeConstructions).toEqual([]);
    const founded = await t.ctx.db
      .select()
      .from(assetTransactions)
      .where(
        and(
          eq(assetTransactions.transactionType, 'FOUNDING'),
          eq(assetTransactions.actorPlayerId, bob.id),
        ),
      );
    expect(founded).toHaveLength(2);
  });
});

it('survives commands of all kinds at the same moment', async () => {
  const { building } = await bob.mustBuild(mineAt(25, 0));
  t.clock.advanceHours(5);
  const army = await besiege(building.id);
  const other = await deploy(alice, camp, { infantry: 5 });
  minutes(6);
  const results = await Promise.all([
    repair(building.id),
    bob.request('POST', `/api/buildings/${building.id}/collect`, {}),
    order(alice, army, 'stop'),
    order(alice, other, 'station', { buildingId: camp }),
    order(alice, army, 'attack', { buildingId: building.id }),
    bob.request('POST', '/api/buildings/collect', {}),
    work(),
  ]);
  for (const res of results) {
    if (typeof res === 'object' && 'statusCode' in res) expect(res.statusCode).toBeLessThan(500);
  }
});
