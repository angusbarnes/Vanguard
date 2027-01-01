import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import type { Army, Convoy, CreateTradeRequest, OwnedBuilding, Trade } from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { inTurn } from '../../apps/server/src/world/queue';
import { seenBy } from './helpers/area';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Trading posts (spec 10): open listings, and goods that go from store to store. */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
let depot: string;
let bobCapital: string;
let bobDepot: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/** Alice is in the west and Bob in the east, with a capital, a warehouse and a trading post each. */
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
  await alice.mustBuild(capitalAt(2, 10));
  depot = await place(alice, 'warehouse', 2, 16);
  await place(alice, 'trading_post', 4, 10);
  bobCapital = (await bob.mustBuild(capitalAt(20, 10))).building.id;
  bobDepot = await place(bob, 'warehouse', 20, 16);
  await place(bob, 'trading_post', 22, 10);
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

const offer = (player: TestPlayer, body: CreateTradeRequest) =>
  player.request('POST', '/api/trades', body);
async function mustOffer(player: TestPlayer, body: CreateTradeRequest): Promise<Trade> {
  const res = await offer(player, body);
  if (res.statusCode !== 200) throw new Error(res.body);
  return res.json().trade;
}
const accept = (player: TestPlayer, trade: Trade, body: object = {}) =>
  player.request('POST', `/api/trades/${trade.id}/accept`, body);
const trades = async (player: TestPlayer): Promise<Trade[]> =>
  (await player.request('GET', '/api/trades')).json().trades;

describe('an open listing', () => {
  it('is seen by everyone, and belongs to the first to accept it', async () => {
    const carol = await addPlayer(t, 'Carol');
    const listing = await mustOffer(alice, {
      offer: { goods: { wood: 100 } },
      request: { goods: { iron: 40 } },
    });
    expect(listing.recipient).toBeNull();
    for (const player of [alice, bob, carol]) {
      expect(await trades(player)).toMatchObject([{ id: listing.id, status: 'open' }]);
    }
    expect(code(await accept(alice, listing))).toBe('OWN_OFFER');
    expect(code(await accept(carol, listing))).toBe('NO_TRADING_POST');
    const decline = await bob.request('POST', `/api/trades/${listing.id}/decline`, {});
    expect(code(decline)).toBe('TRADE_NOT_FOUND');

    const res = await accept(bob, listing);
    expect(res.json().trade).toMatchObject({ status: 'accepted', recipient: { name: 'Bob' } });
    expect(await trades(carol)).toEqual([]);
    expect((await trades(alice))[0]).toMatchObject({ recipient: { name: 'Bob' } });
    expect(code(await accept(bob, listing))).toBe('TRADE_CLOSED');
  });

  it('cannot ask for a certain building', async () => {
    const res = await offer(alice, {
      offer: { goods: { wood: 1 } },
      request: { buildingIds: [bobDepot] },
    });
    expect(code(res)).toBe('BUILDING_IN_OPEN_OFFER');
  });
});

describe('goods', () => {
  it('go from the seller’s warehouse to the buyer’s, and the payment the other way', async () => {
    await fill(depot, { wood: 500 });
    await fill(bobDepot, { iron: 300 });
    const trade = await mustOffer(alice, {
      goodsFrom: depot,
      goodsTo: depot,
      offer: { goods: { wood: 400 } },
      request: { goods: { iron: 200 } },
    });
    expect(trade).toMatchObject({ goodsFrom: { id: depot }, goodsTo: { id: depot } });
    expect((await find(alice, depot)).contents).toEqual({ wood: 100 });
    const res = await accept(bob, trade, { goodsFrom: bobDepot, goodsTo: bobDepot });
    expect(res.statusCode).toBe(200);
    // Paid, but still on the road: they belong to whoever is to get them.
    expect((await find(bob, bobDepot)).contents).toEqual({ iron: 100 });
    expect((await list(bob)).find((c) => c.goods)).toMatchObject({
      kind: 'trade',
      goods: { wood: 400 },
      toBuildingId: bobDepot,
      start: { x: 2.5, y: 16.5 },
    });
    expect((await list(alice)).find((c) => c.goods)).toMatchObject({ goods: { iron: 200 } });
    t.clock.advanceHours(3);
    await work();
    expect((await find(bob, bobDepot)).contents).toEqual({ iron: 100, wood: 400 });
    expect((await find(alice, depot)).contents).toEqual({ wood: 100, iron: 200 });
  });

  it('leave from the closest capital, and arrive at one, without a choice', async () => {
    const trade = await mustOffer(alice, { offer: { goods: { wood: 400 } } });
    const { wood } = await bob.balances();
    await accept(bob, trade);
    expect(await list(bob)).toMatchObject([
      { toBuildingId: bobCapital, start: { x: 2.5, y: 10.5 }, goods: { wood: 400 } },
    ]);
    t.clock.advanceHours(3);
    await work();
    expect((await bob.balances()).wood).toBeGreaterThanOrEqual(wood! + 400);
  });

  it('come back to the warehouse they were taken from', async () => {
    await fill(depot, { wood: 500 });
    const trade = await mustOffer(alice, { goodsFrom: depot, offer: { goods: { wood: 400 } } });
    await alice.request('POST', `/api/trades/${trade.id}/cancel`, {});
    expect((await find(alice, depot)).contents).toEqual({ wood: 500 });
  });

  it('need to be in the store that was chosen, and to fit into it', async () => {
    const wrong = await offer(alice, { goodsFrom: depot, offer: { goods: { wood: 1 } } });
    expect(code(wrong)).toBe('INSUFFICIENT_ASSETS');
    const theirs = await offer(alice, { goodsFrom: bobDepot, offer: { goods: { wood: 1 } } });
    expect(code(theirs)).toBe('BUILDING_NOT_FOUND');

    const trade = await mustOffer(alice, {
      goodsTo: depot,
      offer: { goods: { wood: 10 } },
      request: { goods: { iron: 10 } },
    });
    await fill(bobDepot, { copper: 100_000 });
    expect(code(await accept(bob, trade, { goodsTo: bobDepot }))).toBe('WAREHOUSE_FULL');
    await fill(depot, { copper: 100_000 });
    expect(code(await accept(bob, trade))).toBe('PARTNER_WAREHOUSE_FULL');
  });

  it('are safe from the other party of the trade, and from nobody else', async () => {
    // Armies of Bob's along the way, told to raid.
    const camp = await deploy(11, 13, { cavalry: 20 });
    await bob.request('POST', `/api/armies/${camp.id}/raiding`, { raiding: true });
    const trade = await mustOffer(alice, {
      offer: { goods: { wood: 10 } },
      request: { goods: { iron: 100 } },
    });
    await accept(bob, trade);
    const payment = (await list(alice)).find((c) => c.goods)!;
    const raid = await bob.request('POST', `/api/armies/${camp.id}/raid`, {
      convoyId: payment.id,
    });
    expect(code(raid)).toBe('TRADE_CONVOY');
    await bob.request('POST', `/api/armies/${camp.id}/move`, { x: 11.5, y: 10.5 });
    const { iron } = await alice.balances();
    t.clock.advanceHours(4);
    await work();
    expect((await alice.balances()).iron).toBeGreaterThanOrEqual(iron! + 100);
  });
});
