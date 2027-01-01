import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { instanceTransferEntries, transferEntries } from '@vanguard/game-engine';
import type { Army, CreateTradeRequest, Trade } from '@vanguard/shared';
import { getBalances, getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { createUniqueAsset, postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as seeds from '../../apps/server/src/battles/seeds';
import { inTurn, readWorld } from '../../apps/server/src/world/queue';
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

/** Direct trade between players (spec 10). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** Barracks, far enough apart that nothing of one notices the other. */
let camp: string;
let fort: string;
let alicePost: string;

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
    await adjust(player, { wood: 2000, iron: 2000, copper: 2000, gold: 500 });
  }
  camp = await place(alice, 'barracks', 22, 3);
  alicePost = await place(alice, 'trading_post', 24, 3);
  fort = await place(bob, 'barracks', 5, 3);
  await place(bob, 'trading_post', 3, 3);
  await pass(10);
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
/** Lets game time pass, with the worker running. */
async function pass(hours: number) {
  t.clock.advanceHours(hours);
  await runWorker(t, worldId);
}
const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
const row = async (id: string) =>
  (await t.ctx.db.select().from(buildings).where(eq(buildings.id, id)))[0]!;
const inside = async (id: string) => {
  const { inventoryAccountId } = await row(id);
  return readWorld(t.ctx, () => getBalances(t.ctx.db, inventoryAccountId));
};
const listArmies = async (player: TestPlayer): Promise<Army[]> =>
  (await player.request('GET', '/api/armies')).json().armies;
const ownArmies = async (player: TestPlayer) =>
  (await listArmies(player)).filter((a) => a.ownerId === player.id);
const trades = async (player: TestPlayer): Promise<Trade[]> =>
  (await player.request('GET', '/api/trades')).json().trades;

/** Puts units or goods into a building without waiting for them. */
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

const send = (from: TestPlayer, to: TestPlayer, body: Omit<CreateTradeRequest, 'toPlayerId'>) =>
  from.request('POST', '/api/trades', { toPlayerId: to.id, ...body });
async function mustSend(
  from: TestPlayer,
  to: TestPlayer,
  body: Omit<CreateTradeRequest, 'toPlayerId'>,
): Promise<Trade> {
  const res = await send(from, to, body);
  if (res.statusCode !== 200) throw new Error(`No offer: ${res.body}`);
  return res.json().trade;
}
const answer = (player: TestPlayer, trade: Trade, how: string, body: object = {}) =>
  player.request('POST', `/api/trades/${trade.id}/${how}`, body);
async function mustAccept(player: TestPlayer, trade: Trade, body: object = {}) {
  const res = await answer(player, trade, 'accept', body);
  if (res.statusCode !== 200) throw new Error(`Not accepted: ${res.body}`);
}

describe('the trading post', () => {
  it('is needed to offer, and by both to accept', async () => {
    const carol = await addPlayer(t, 'Carol');
    await adjust(carol, { iron: 100 });
    const without = await send(carol, alice, { offer: { goods: { iron: 10 } } });
    expect(without.json().error.code).toBe('NO_TRADING_POST');

    const trade = await mustSend(alice, carol, { offer: { goods: { iron: 10 } } });
    const refused = await answer(carol, trade, 'accept');
    expect(refused.json().error.code).toBe('NO_TRADING_POST');

    const list = (await alice.request('GET', '/api/players')).json().players;
    expect(list).toMatchObject([
      { name: 'Bob', canTrade: true },
      { name: 'Carol', canTrade: false },
    ]);
  });
});

describe('goods', () => {
  it('leave the seller at once and change hands when accepted, only once', async () => {
    const before = { alice: await alice.balances(), bob: await bob.balances() };
    const trade = await mustSend(alice, bob, {
      offer: { goods: { iron: 100 } },
      request: { goods: { gold: 30 } },
    });
    expect((await alice.balances()).iron).toBe(before.alice.iron! - 100);
    expect((await bob.balances()).gold).toBe(before.bob.gold);
    expect(await trades(bob)).toMatchObject([
      { id: trade.id, status: 'open', offered: { goods: { iron: 100 } } },
    ]);

    // Only the player it was sent to may accept it.
    expect((await answer(alice, trade, 'accept')).statusCode).toBe(404);
    await mustAccept(bob, trade);
    expect(await bob.balances()).toMatchObject({
      iron: before.bob.iron! + 100,
      gold: before.bob.gold! - 30,
    });
    expect((await alice.balances()).gold).toBe(before.alice.gold! + 30);
    expect((await answer(bob, trade, 'accept')).json().error.code).toBe('TRADE_CLOSED');
    expect((await answer(alice, trade, 'cancel')).json().error.code).toBe('TRADE_CLOSED');
    expect((await trades(alice))[0]?.status).toBe('accepted');
  });

  it('come back when the offer is cancelled, declined or runs out', async () => {
    const before = (await alice.balances()).iron;
    const offer = () => mustSend(alice, bob, { offer: { goods: { iron: 100 } }, hours: 2 });

    expect((await answer(bob, await offer(), 'cancel')).statusCode).toBe(404);
    const [cancelled] = await trades(alice);
    await answer(alice, cancelled!, 'cancel');
    await answer(bob, await offer(), 'decline');
    const lapsed = await offer();
    expect((await alice.balances()).iron).toBe(before! - 100);
    t.clock.advanceHours(3);
    // It runs out before the command, even if nothing else has looked at it since.
    expect((await answer(bob, lapsed, 'accept')).json().error.code).toBe('TRADE_CLOSED');

    expect((await alice.balances()).iron).toBe(before);
    expect((await trades(alice)).map((o) => o.status).sort()).toEqual([
      'cancelled',
      'declined',
      'expired',
    ]);
  });

  it('cannot be promised beyond what there is', async () => {
    const tooMuch = await send(alice, bob, { offer: { goods: { iron: 100_000 } } });
    expect(tooMuch.json().error.code).toBe('INSUFFICIENT_ASSETS');
    expect((await send(alice, alice, { offer: { goods: { iron: 1 } } })).json().error.code).toBe(
      'OWN_OFFER',
    );
    expect((await send(alice, bob, {})).json().error.code).toBe('NOTHING_OFFERED');

    // A buyer without the price cannot accept, and nothing moves.
    const trade = await mustSend(alice, bob, {
      offer: { goods: { iron: 1 } },
      request: { goods: { engines: 50 } },
    });
    expect((await answer(bob, trade, 'accept')).json().error.code).toBe('INSUFFICIENT_ASSETS');
    expect((await trades(bob))[0]?.status).toBe('open');
  });
});

describe('units', () => {
  it('march to their new garrisons, and the two columns leave each other alone', async () => {
    await stock(camp, { infantry: 30 });
    await stock(fort, { cavalry: 10 });
    const trade = await mustSend(alice, bob, {
      offer: { units: [{ buildingId: camp, units: { infantry: 20 } }] },
      request: { units: { cavalry: 10 } },
      receiveAt: camp,
    });
    expect(await inside(camp)).toEqual({ infantry: 10 });

    const wrong = await answer(bob, trade, 'accept', {
      unitsFrom: [{ buildingId: fort, units: { cavalry: 9 } }],
      receiveAt: fort,
    });
    expect(wrong.json().error.code).toBe('WRONG_UNITS');

    await mustAccept(bob, trade, {
      unitsFrom: [{ buildingId: fort, units: { cavalry: 10 } }],
      receiveAt: fort,
    });
    const [toBob] = await ownArmies(bob);
    const [toAlice] = await ownArmies(alice);
    expect(toBob).toMatchObject({ units: { infantry: 20 }, safeConductFrom: alice.id });
    expect(toAlice).toMatchObject({ units: { cavalry: 10 }, safeConductFrom: bob.id });

    // Their ways cross half way, on the same road.
    for (let hour = 0; hour < 48; hour++) await pass(1);
    expect(await inside(fort)).toEqual({ infantry: 20 });
    expect(await inside(camp)).toEqual({ infantry: 10, cavalry: 10 });
    expect((await alice.request('GET', '/api/battles')).json().battles).toEqual([]);
  });

  it('lose their safe conduct with the next order', async () => {
    await stock(camp, { infantry: 30 });
    const trade = await mustSend(alice, bob, {
      offer: { units: [{ buildingId: camp, units: { infantry: 20 } }] },
    });
    await mustAccept(bob, trade, { receiveAt: fort });
    const [army] = await ownArmies(bob);
    const res = await bob.request('POST', `/api/armies/${army!.id}/move`, { x: 15, y: 15 });
    expect(res.json().army.safeConductFrom).toBeNull();
  });

  it('go back where they were taken from, and keep their building at home', async () => {
    await stock(camp, { infantry: 30 });
    const trade = await mustSend(alice, bob, {
      offer: { units: [{ buildingId: camp, units: { infantry: 30 } }] },
    });
    const give = await send(alice, bob, { offer: { buildingIds: [camp] } });
    expect(give.json().error.code).toBe('UNITS_IN_ESCROW');
    await answer(alice, trade, 'cancel');
    expect(await inside(camp)).toEqual({ infantry: 30 });
  });
});

describe('buildings', () => {
  it('change hands where they stand, with what is inside', async () => {
    const mine = (await alice.mustBuild(mineAt(2, 0))).building.id;
    await pass(10);
    const trade = await mustSend(alice, bob, {
      offer: { buildingIds: [mine] },
      request: { goods: { gold: 10 } },
    });
    // Until then it is the seller's in every way.
    await pass(5);
    expect((await row(mine)).ownerPlayerId).toBe(alice.id);

    await mustAccept(bob, trade);
    expect((await row(mine)).ownerPlayerId).toBe(bob.id);
    expect((await inside(mine)).iron).toBeGreaterThan(0);
    const collect = (player: TestPlayer) =>
      player.request('POST', `/api/buildings/${mine}/collect`, {});
    expect((await collect(alice)).statusCode).toBe(404);
    expect((await collect(bob)).statusCode).toBe(200);
  });

  it('pays a capital’s income to whoever had it at the time', async () => {
    const capital = (await alice.mustBuild(capitalAt(15, 15))).building.id;
    await pass(48);
    const before = await alice.balances();
    const theirs = await bob.balances();
    const trade = await mustSend(alice, bob, { offer: { buildingIds: [capital] }, hours: 48 });
    await pass(24);
    await mustAccept(bob, trade);
    const after = await alice.balances();
    expect(after.wood).toBeGreaterThan(before.wood!);
    expect(await bob.balances()).toEqual(theirs);
  });

  it('can be asked for', async () => {
    const trade = await mustSend(alice, bob, {
      offer: { goods: { gold: 100 } },
      request: { buildingIds: [fort] },
    });
    await mustAccept(bob, trade);
    expect((await row(fort)).ownerPlayerId).toBe(alice.id);
  });

  it('voids the offer when it is destroyed, and gets no protection from it', async () => {
    await stock(fort, { infantry: 200 });
    const army = (
      await bob.request('POST', '/api/armies', {
        from: { type: 'building', id: fort },
        units: { infantry: 200 },
      })
    ).json().army as Army;
    const iron = (await alice.balances()).iron!;
    const trade = await mustSend(alice, bob, {
      offer: { buildingIds: [alicePost], goods: { iron: 50 } },
      hours: 168,
    });
    const attack = await bob.request('POST', `/api/armies/${army.id}/attack`, {
      buildingId: alicePost,
    });
    expect(attack.statusCode).toBe(200);
    expect((await answer(bob, trade, 'accept')).json().error.code).toBe('BUILDING_UNDER_ATTACK');

    for (let hour = 0; hour < 72; hour++) await pass(1);
    expect((await row(alicePost)).status).toBe('destroyed');
    expect((await trades(alice))[0]).toMatchObject({ status: 'void' });
    expect((await alice.balances()).iron).toBe(iron);
  });
});

describe('trophies', () => {
  it('can be given, and come back from a cancelled offer', async () => {
    const { accountId } = await alice.assets();
    const trophyId = await inTurn(t.ctx, async (tx) => {
      const source = await getSystemAccountId(tx, worldId, 'battle');
      const [type] = [...t.ctx.definitions.trophies.keys()];
      const id = await createUniqueAsset(tx, type!, source, {
        battleId: '00000000-0000-4000-8000-000000000000',
        battleName: 'Battle of the Test',
        location: { x: 1, y: 1 },
        wonAt: t.clock.now().toISOString(),
        summary: 'Won by being there.',
      });
      await postTransaction(tx, {
        worldId,
        type: 'TROPHY',
        actorPlayerId: null,
        description: 'setup',
        gameTime: t.clock.now().getTime(),
        entries: instanceTransferEntries(source, accountId, type!, id),
      });
      return id;
    });

    const held = async (player: TestPlayer) =>
      (await player.assets()).uniqueAssets
        .filter((a) => t.ctx.definitions.trophies.has(a.assetId))
        .map((a) => a.instanceId);
    const first = await mustSend(alice, bob, { offer: { trophyIds: [trophyId] } });
    expect(await held(alice)).toEqual([]);
    await answer(alice, first, 'cancel');
    expect(await held(alice)).toEqual([trophyId]);

    const second = await mustSend(alice, bob, { offer: { trophyIds: [trophyId] } });
    await mustAccept(bob, second);
    expect(await held(bob)).toEqual([trophyId]);
  });
});
