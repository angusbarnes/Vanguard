import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { armies, assetTransactions, battleParticipants, players } from '@vanguard/db';
import {
  trophyPropertiesSchema,
  type Army,
  type Battle,
  type BattleDetailResponse,
  type GoodsTotalsResponse,
  type UnitHolder,
} from '@vanguard/shared';
import { foreignArmyName } from '../../apps/server/src/armies/records';
import * as seeds from '../../apps/server/src/battles/seeds';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as publish from '../../apps/server/src/realtime/publish';
import { armiesFor } from './helpers/area';
import {
  addPlayer,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Encounters, battles, retreat and pursuit (Milestone 6). The rules have unit tests. */

const SEED = 2;

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let carol: TestPlayer;
/** Each player's barracks: Alice at (5, 5), Bob at (15, 5), Carol at (5, 15). */
let home: Map<TestPlayer, UnitHolder>;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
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
  // The same luck every time.
  vi.spyOn(seeds, 'newBattleSeed').mockReturnValue(SEED);
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  carol = await addPlayer(t, 'Carol');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  home = new Map();
  for (const [player, x, y] of [
    [alice, 5, 5],
    [bob, 15, 5],
    [carol, 5, 15],
  ] as const) {
    const res = await bob.request('POST', '/api/admin/assets/adjust', {
      playerId: player.id,
      assets: { wood: 9000, iron: 9000, copper: 9000, gold: 9000 },
      reason: 'setup',
    });
    expect(res.statusCode).toBe(200);
    const { building } = await player.mustBuild({ buildingType: 'barracks', x, y });
    home.set(player, { type: 'building', id: building.id });
  }
  t.clock.advanceHours(2);
  for (const [player, { id }] of home) {
    const res = await player.request('POST', `/api/buildings/${id}/jobs`, {
      recipeId: 'infantry',
      quantity: 40,
    });
    expect(res.statusCode).toBe(201);
  }
  t.clock.advanceHours(8);
}

const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const work = () => runWorker(t, worldId);
const now = () => t.clock.now().getTime();

async function deploy(player: TestPlayer, infantry: number): Promise<Army> {
  const res = await player.request('POST', '/api/armies', {
    from: home.get(player),
    units: { infantry },
  });
  if (res.statusCode !== 201) throw new Error(`No army: ${res.body}`);
  t.clock.advanceHours(0.001); // Whoever stands there first becomes side 1.
  return res.json().army;
}
const order = (player: TestPlayer, army: Army, name: string, payload: object = {}) =>
  player.request('POST', `/api/armies/${army.id}/${name}`, payload);
const move = (player: TestPlayer, army: Army, x: number, y: number) =>
  order(player, army, 'move', { x, y });
const join = (player: TestPlayer, army: Army, battle: Battle, side: number) =>
  player.request('POST', `/api/battles/${battle.id}/join`, { armyId: army.id, side });
const listBattles = async (p = alice): Promise<Battle[]> =>
  (await p.request('GET', '/api/battles')).json().battles;
const detail = async (battle: Battle, p = alice): Promise<BattleDetailResponse> =>
  (await p.request('GET', `/api/battles/${battle.id}`)).json();
const find = async (army: Army, p = alice): Promise<Army | undefined> =>
  (await armiesFor(t, p)).find((a) => a.id === army.id);
const inBattle = (battle: Battle, army: Army) => battle.armies.find((a) => a.armyId === army.id);

/** Alice marches on Bob, who stands at his barracks, until they meet. */
async function meet(hers = 40, his = 20): Promise<{ a: Army; b: Army; battle: Battle }> {
  const b = await deploy(bob, his);
  const a = await deploy(alice, hers);
  expect((await move(alice, a, 15.5, 5.5)).statusCode).toBe(200);
  t.clock.advanceHours(1.3);
  await work();
  const [battle] = await listBattles();
  if (!battle) throw new Error('No battle began');
  return { a, b, battle };
}

describe('a battle', () => {
  it('begins on contact, costs both sides units, and ends with a winner', async () => {
    const notify = vi.spyOn(publish, 'publishToPlayer');
    const { a, b, battle } = await meet();
    expect(battle).toMatchObject({ completedAt: null, winner: null });
    expect(battle.location.x).toBeCloseTo(14.5, 2);
    expect(battle.location.y).toBeCloseTo(5.5, 5);
    expect(inBattle(battle, b)).toMatchObject({ side: 1, status: 'fighting', ownerName: 'Bob' });
    expect(inBattle(battle, a)).toMatchObject({ side: 2, initialSize: 40 });
    expect(await find(a)).toMatchObject({ battleId: battle.id });

    // Neither side has ammunition, so this takes a while.
    for (let i = 0; i < 60; i++) {
      t.clock.advanceHours(0.25);
      await work();
    }
    const { battle: over, rounds } = await detail(battle);
    expect(over).toMatchObject({ winner: 2, nextRoundAt: null, round: rounds.length });
    expect(over.completedAt).toBe(rounds.at(-1)?.at);
    expect(inBattle(over, b)).toMatchObject({ status: 'destroyed', size: 0 });
    const survivor = await find(a);
    expect(survivor).toMatchObject({ battleId: null, size: inBattle(over, a)?.size });
    expect(survivor?.size).toBeLessThan(40);
    expect(rounds.at(-1)?.left).toEqual([0, survivor?.size]);
    expect(rounds.reduce((n, r) => n + r.lost[0], 0)).toBe(20);
    expect(await find(b)).toBeUndefined();

    const messages = notify.mock.calls.map(([, , , payload]) => JSON.stringify(payload)).join();
    const fight = `${a.name} is fighting ${foreignArmyName(b)}: ${battle.name} (14, 5).`;
    expect(messages).toContain(fight);
    expect(messages).toContain(`${b.name} was destroyed: ${battle.name} (14, 5).`);
    // Losses change neither the name of the survivors, nor that of the fallen in the records.
    expect(survivor?.name).toBe(a.name);
    expect(inBattle(over, b)).toMatchObject({ name: b.name, ownerColour: 2 });
    expect(messages).toContain(`You won: ${battle.name} (14, 5).`);
    expect(messages).toContain(`You lost: ${battle.name} (14, 5).`);
    const totals = (await alice.request('GET', '/api/assets/totals')).json<GoodsTotalsResponse>();
    const fallen = totals.days.flatMap((d) => d.flows.filter((f) => f.type === 'BATTLE_LOSSES'));
    const losses = inBattle(over, a)!.losses!;
    expect(fallen).toEqual(
      Object.entries(losses).map(([assetId, lost]) => ({
        type: 'BATTLE_LOSSES',
        assetId,
        gained: 0,
        lost,
      })),
    );
    expect(losses.infantry).toBeGreaterThan(0);
  });

  it('gives the same result when the worker was away the whole time', async () => {
    const run = async (steps: number) => {
      await setUp();
      const started = now();
      const b = await deploy(bob, 35); // Nearly even, so that luck counts.
      const a = await deploy(alice, 40);
      await move(alice, a, 15.5, 5.5);
      for (let i = 0; i < steps; i++) {
        t.clock.advanceHours(10 / steps);
        await work();
      }
      const [battle] = await listBattles();
      if (!battle) throw new Error('No battle');
      const { rounds } = await detail(battle);
      const since = (time: string | null) => (time ? Date.parse(time) - started : null);
      return {
        times: [since(battle.startedAt), since(battle.completedAt)],
        sizes: [a, b].map((x) => inBattle(battle, x)?.size),
        // Conditions are kept by army id, which differs from one run to the next.
        rounds: rounds.map((r) => ({
          ...r,
          at: since(r.at),
          conditions: Object.values(r.conditions ?? {})
            .map((c) => JSON.stringify(c))
            .sort(),
        })),
      };
    };
    const late = await run(1);
    expect(late.rounds.length).toBeGreaterThan(10);
    expect(await run(40)).toEqual(late);
  });

  it('brings an overdue battle up to date before an order counts', async () => {
    const b = await deploy(bob, 5);
    const a = await deploy(alice, 40);
    await move(alice, a, 15.5, 5.5);
    t.clock.advanceHours(12);
    // Nothing has run, but Bob's army has been dead for hours.
    expect(code(await move(bob, b, 25, 15))).toBe('ARMY_NOT_FOUND');
    // Alice's was stopped by the battle and is free to go.
    const res = await move(alice, a, 5.5, 5.5);
    expect(res.statusCode).toBe(200);
    expect(res.json().army.start.x).toBeCloseTo(13.5, 1);
    expect((await listBattles())[0]).toMatchObject({ winner: 2 });
  });

  it('allows no splitting, merging, pursuit or joining from within', async () => {
    const { a, b, battle } = await meet();
    const holder = { type: 'army', id: a.id };
    const units = { infantry: 1 };
    const codes = [
      await alice.request('POST', '/api/armies', { from: holder, units }),
      await alice.request('POST', '/api/armies/transfer', {
        from: holder,
        to: home.get(alice),
        units,
      }),
      await order(alice, a, 'pursue', { targetArmyId: b.id }),
      await join(alice, a, battle, 2),
    ].map(code);
    expect(codes).toEqual(Array(4).fill('ARMY_IN_BATTLE'));
  });

  it('survives orders given at the same moment', async () => {
    const [a, b, c] = [await deploy(alice, 20), await deploy(bob, 20), await deploy(carol, 20)];
    const results = await Promise.all([
      move(alice, a, 10, 8),
      move(bob, b, 10, 8),
      move(carol, c, 10, 8),
      deploy(alice, 5),
      deploy(bob, 5),
      work(),
    ]);
    expect(results.slice(0, 3).map((r) => (r as { statusCode: number }).statusCode)).toEqual([
      200, 200, 200,
    ]);
    t.clock.advanceHours(3);
    await Promise.all([work(), work()]);
    const battles = await listBattles();
    expect(battles).toHaveLength(1);
    expect(battles[0]?.armies).toHaveLength(3);
  });
});

describe('who sees what', () => {
  it('shows everyone the sizes and participants the units', async () => {
    const { a, battle } = await meet();
    t.clock.advanceHours(1);
    await work();
    const [seen] = await listBattles(carol);
    expect(seen?.id).toBe(battle.id);
    expect(inBattle(seen!, a)).toMatchObject({ units: null, losses: null });
    const size = inBattle(seen!, a)?.size;
    expect(size).toBeLessThan(40);
    expect(inBattle((await listBattles(bob))[0]!, a)?.units).toEqual({ infantry: size });

    t.clock.advanceHours(12);
    await work();
    // The grave is there for everyone, still without compositions.
    const [grave] = await listBattles(carol);
    expect(grave).toMatchObject({ id: battle.id, winner: 2, location: battle.location });
    expect(inBattle(grave!, a)).toMatchObject({ units: null, losses: null });
    expect(JSON.stringify(grave)).not.toContain('seed');
    expect(await listBattles(bob)).toHaveLength(1);
  });
});

describe('trophies', () => {
  const trophies = async (p: TestPlayer) =>
    (await p.assets()).uniqueAssets.filter((a) => t.ctx.definitions.trophies.has(a.assetId));

  it('go to the victor, with the story of the battle', async () => {
    const { battle } = await meet();
    expect(battle.name).toMatch(/\w+ \w+/);
    t.clock.advanceHours(12);
    await work();
    const { battle: over } = await detail(battle);
    const [trophy, ...more] = await trophies(alice);
    expect(more).toEqual([]);
    const story = trophyPropertiesSchema.parse(trophy?.properties);
    expect(story).toMatchObject({
      battleId: battle.id,
      battleName: battle.name,
      location: battle.location,
      wonAt: over.completedAt,
    });
    expect(story.summary).toMatch(
      /^Alice defeated Bob in \d+ rounds, with 40 units against 20\. They lost \d+ and 20\.$/,
    );
    expect(await trophies(bob)).toEqual([]);
    const posted = await t.ctx.db
      .select()
      .from(assetTransactions)
      .where(eq(assetTransactions.transactionType, 'TROPHY'));
    expect(posted.map((p) => p.referenceId)).toEqual([battle.id]);
  });

  it('go to every ally who was there at the end, one each', async () => {
    const { battle } = await meet(40, 40);
    await join(carol, await deploy(carol, 40), battle, 1);
    t.clock.advanceHours(24);
    await work();
    expect((await detail(battle)).battle.winner).toBe(1);
    const [his, hers] = [await trophies(bob), await trophies(carol)];
    expect([his.length, hers.length]).toEqual([1, 1]);
    expect(his[0]?.instanceId).not.toBe(hers[0]?.instanceId);
    expect(his[0]?.properties).toEqual(hers[0]?.properties);
    expect(await trophies(alice)).toEqual([]);
  });

  it('need at least five units on each side at one time', async () => {
    const notify = vi.spyOn(publish, 'publishToPlayer');
    const { battle } = await meet(40, 4);
    t.clock.advanceHours(12);
    await work();
    expect((await detail(battle)).battle.winner).toBe(2);
    expect(await trophies(alice)).toEqual([]);
    const messages = notify.mock.calls.map(([, , , payload]) => JSON.stringify(payload)).join();
    expect(messages).toContain(`No trophy for ${battle.name}: each side needs 5 units`);
  });

  it('count reinforcements who fight beside the first', async () => {
    const { battle } = await meet(40, 4);
    const second = await deploy(bob, 3); // One of the four has fallen by now.
    expect(inBattle((await detail(battle)).battle, second)).toBeDefined();
    t.clock.advanceHours(12);
    await work();
    expect(await trophies(alice)).toHaveLength(1);
  });
});

describe('honored graves', () => {
  const honor = (p: TestPlayer, battle: Battle) =>
    p.request('POST', `/api/battles/${battle.id}/honor`);

  it('are cleared for one player, on every device', async () => {
    const { battle } = await meet();
    expect(code(await honor(alice, battle))).toBe('BATTLE_NOT_OVER');
    t.clock.advanceHours(12);
    await work();
    const notify = vi.spyOn(publish, 'publishToPlayer');
    expect((await honor(alice, battle)).statusCode).toBe(204);
    expect((await honor(alice, battle)).statusCode).toBe(204); // Again, from another device.
    expect(notify).toHaveBeenCalledWith(expect.anything(), alice.id, 'player.grave.honored', {
      battleId: battle.id,
    });
    expect((await listBattles(alice))[0]?.honored).toBe(true);
    expect((await detail(battle)).battle.honored).toBe(true);
    expect((await listBattles(bob))[0]?.honored).toBe(false);
  });
});

describe('reinforcement', () => {
  it('joins the side the player chose', async () => {
    const { battle, b } = await meet(40, 40);
    const c = await deploy(carol, 40);
    const res = await join(carol, c, battle, 1);
    expect(res.json().army).toMatchObject({ joiningBattleId: battle.id });
    expect((await find(c))?.joiningBattleId).toBeNull(); // A secret until she is there.
    t.clock.advanceHours(1.8);
    await work();
    const { battle: later } = await detail(battle);
    expect(inBattle(later, c)?.side).toBe(inBattle(later, b)?.side);

    t.clock.advanceHours(24);
    await work();
    // Alice is beaten; the winners stand side by side in peace.
    expect((await detail(battle)).battle.winner).toBe(1);
    expect(await find(c)).toMatchObject({ battleId: null });
    expect((await listBattles(bob)).filter((x) => !x.completedAt)).toEqual([]);
  });

  it('does not let a player fight on both sides', async () => {
    const { battle } = await meet(20, 20);
    const second = await deploy(alice, 10);
    expect(code(await join(alice, second, battle, 1))).toBe('OTHER_SIDE');
    expect((await join(alice, second, battle, 2)).statusCode).toBe(200);
    t.clock.advanceHours(24);
    await work();
    const { battle: over } = await detail(battle);
    expect(inBattle(over, second)?.side).toBe(2);
    expect(over.winner).toBe(2);
    // There is nothing left to join.
    expect(code(await join(carol, await deploy(carol, 5), battle, 1))).toBe('BATTLE_NOT_FOUND');
  });
});

describe('retreat', () => {
  it('takes an army out with a penalty, and cannot be caught again at once', async () => {
    const { a, b, battle } = await meet(40, 40);
    expect(code(await move(alice, a, 14, 5))).toBe('INSIDE_BATTLE');
    const res = await move(alice, a, 5.5, 5.5);
    expect(res.json().army).toMatchObject({ battleId: battle.id });
    expect(inBattle((await detail(battle)).battle, a)?.status).toBe('retreating');

    t.clock.advanceHours(0.25);
    await work();
    const { battle: over } = await detail(battle);
    expect(over.winner).toBe(1);
    const escaped = inBattle(over, a);
    expect(escaped?.status).toBe('retreated');
    expect(inBattle(over, b)?.status).toBe('survived');
    const free = await find(a);
    expect(free).toMatchObject({ battleId: null, size: escaped?.size });
    expect(free!.size).toBeLessThanOrEqual(38);
    expect(Date.parse(free!.engageableFrom) - Date.parse(over.completedAt!)).toBe(30 * 60_000);
    t.clock.advanceHours(5);
    await work();
    expect(await listBattles()).toHaveLength(1);
  });

  it('can be called off by standing still', async () => {
    const { a, battle } = await meet(40, 40);
    await move(alice, a, 5.5, 5.5);
    expect((await order(alice, a, 'stop')).statusCode).toBe(200);
    t.clock.advanceHours(1);
    await work();
    const { battle: later } = await detail(battle);
    expect(later.completedAt).toBeNull();
    expect(inBattle(later, a)?.status).toBe('fighting');
  });
});

describe('pursuit', () => {
  it('follows a target that changes course, and starts a battle', async () => {
    const b = await deploy(bob, 20);
    const a = await deploy(alice, 20);
    expect(code(await order(alice, a, 'pursue', { targetArmyId: a.id }))).toBe('OWN_ARMY');
    const chase = await order(alice, a, 'pursue', { targetArmyId: b.id });
    expect(chase.json().army).toMatchObject({
      pursuingArmyId: b.id,
      destination: { x: 15.5, y: 5.5 },
    });
    expect((await find(a, bob))?.pursuingArmyId).toBeNull();
    await move(bob, b, 15.5, 12);
    expect((await find(a))?.destination.y).toBeGreaterThan(6);
    t.clock.advanceHours(6);
    await work();
    expect((await listBattles())[0]?.armies).toHaveLength(2);
  });

  it('ends when the target goes inside', async () => {
    const b = await deploy(bob, 20);
    const a = await deploy(alice, 20);
    await order(alice, a, 'pursue', { targetArmyId: b.id });
    await bob.request('POST', '/api/armies/transfer', {
      from: { type: 'army', id: b.id },
      to: home.get(bob),
      units: { infantry: 20 },
    });
    expect(await find(a)).toMatchObject({ pursuingArmyId: null });
    t.clock.advanceHours(6);
    await work();
    expect(await listBattles()).toEqual([]); // Garrisons do not fight.
    expect(code(await order(alice, a, 'pursue', { targetArmyId: b.id }))).toBe('TARGET_NOT_FOUND');
  });
});

it('keeps a truce when an army splits', async () => {
  const { a } = await meet(40, 40);
  await move(alice, a, 5.5, 5.5);
  t.clock.advanceHours(0.25);
  await order(alice, a, 'stop');
  const res = await alice.request('POST', '/api/armies', {
    from: { type: 'army', id: a.id },
    units: { infantry: 5 },
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().army.engageableFrom).toBe((await find(a))?.engageableFrom);
});

it('records every army once per battle, also after coming back', async () => {
  // Carol keeps the battle going while Alice leaves and returns.
  const c = await deploy(carol, 40);
  await move(carol, c, 14.5, 9.5);
  t.clock.advanceHours(3);
  const { a, battle } = await meet(40, 40);
  await join(carol, c, battle, 2);
  t.clock.advanceHours(0.4);
  await move(alice, a, 10, 5.5);
  t.clock.advanceHours(0.3);
  expect((await join(alice, a, battle, 2)).statusCode).toBe(200);
  t.clock.advanceHours(0.6);
  await work();
  const rows = await t.ctx.db
    .select()
    .from(battleParticipants)
    .where(and(eq(battleParticipants.battleId, battle.id), eq(battleParticipants.armyId, a.id)));
  expect(rows).toHaveLength(1);
  const { battle: later } = await detail(battle);
  const entry = inBattle(later, a)!;
  expect(entry.status).toBe('fighting');
  expect(entry.initialSize).toBe(40);
  const [row] = await t.ctx.db.select().from(armies).where(eq(armies.id, a.id));
  expect(row?.battleId).toBe(battle.id);
  expect(entry.size).toBe((await find(a))?.size);
});
