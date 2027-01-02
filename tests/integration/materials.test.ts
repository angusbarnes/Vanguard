import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import { constructionCost, transferEntries } from '@vanguard/game-engine';
import {
  materialsOfferSchema,
  type AssetAmounts,
  type EconomyResponse,
  type GoodsTotalsResponse,
  type MarketResponse,
} from '@vanguard/shared';
import { findPlayerAccountId, getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { advanceMarket } from '../../apps/server/src/market/prices';
import { getWorldByKey } from '../../apps/server/src/world/service';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  give,
  importGameWorld,
  mineAt,
  stopCollections,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Having what is missing for an order bought from the market (spec 8.8). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
/** Alice has a capital and a bank, and the market has a stock of everything. */
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  await alice.mustBuild(capitalAt(5, 3));
  await alice.mustBuild({ buildingType: 'bank', x: 7, y: 3 });
  await alice.mustBuild(mineAt(2, 0)); // The first is free; the next one is paid for.
  t.clock.advanceHours(12);
  await stopCollections(t);
  await advanceMarket(t.ctx, await getWorldByKey(t.ctx.db, GAME_WORLD_KEY));
});
afterEach(async () => {
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
const offerIn = (res: { json: () => { error: { details?: unknown } } }) =>
  materialsOfferSchema.parse(res.json().error.details);
const listing = async (assetId: string) =>
  (await alice.request('GET', '/api/market'))
    .json<MarketResponse>()
    .listings.find((l) => l.assetId === assetId)!;
const costOf = (buildingType: string) =>
  constructionCost(t.ctx.definitions.buildings.get(buildingType)!, 0);

/** Sells enough on the market to have coins to buy with. */
async function earn() {
  await give(t, worldId, alice, { crude_oil: 3000 });
  const res = await alice.request('POST', '/api/market/orders', {
    side: 'sell',
    assetId: 'crude_oil',
    quantity: 3000,
  });
  expect(res.statusCode).toBe(200);
}

/** Takes goods away until she has half of what the first of a cost asks for. */
async function leaveHalf(cost: AssetAmounts) {
  const [[assetId, amount]] = Object.entries(cost) as [[string, number]];
  const short = Math.ceil(amount / 2);
  const spare = ((await alice.balances())[assetId] ?? 0) - (amount - short);
  await inTurn(t.ctx, async (tx) => {
    await postTransaction(tx, {
      worldId,
      type: 'ADMIN_ADJUSTMENT',
      actorPlayerId: null,
      description: 'For a test',
      gameTime: t.clock.now().getTime(),
      entries: transferEntries(
        (await findPlayerAccountId(tx, worldId, alice.id))!,
        await getSystemAccountId(tx, worldId, 'grants'),
        { [assetId]: spare },
      ),
    });
  });
  return { assetId, short };
}

describe('buying what is missing', () => {
  it('asks first, and then buys it on the way into the building', async () => {
    await earn();
    const cost = costOf('mine');
    const { assetId, short } = await leaveHalf(cost);
    const before = await alice.balances();
    const coins = await alice.coins();
    const { stock } = await listing(assetId);

    const asked = await alice.build(mineAt(3, 0));
    expect(code(asked)).toBe('CAN_BUY_MATERIALS');
    const offer = offerIn(asked);
    expect(offer.goods).toEqual({ [assetId]: short });
    expect(offer.coins).toBeGreaterThan(offer.tax);
    // Asking changed nothing.
    expect(await alice.balances()).toEqual(before);

    const low = await alice.build({ ...mineAt(3, 0), buy: { maxCoins: offer.coins - 1 } });
    expect(code(low)).toBe('CAN_BUY_MATERIALS');

    const built = await alice.mustBuild({ ...mineAt(3, 0), buy: { maxCoins: offer.coins } });
    expect(built.building.paidCost).toEqual(cost);
    expect(await alice.coins()).toBe(coins - offer.coins);
    expect((await listing(assetId)).stock).toBe(stock - short);
    expect((await alice.balances())[assetId] ?? 0).toBe(0);

    // The day's totals show it as bought on the market.
    const { days } = (await alice.request('GET', '/api/assets/totals')).json<GoodsTotalsResponse>();
    expect(days[0]!.flows).toContainEqual({
      type: 'MARKET_PURCHASE',
      assetId,
      gained: short,
      lost: 0,
    });
    await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, alice.id));
    const report = (await alice.request('GET', '/api/admin/economy')).json<EconomyResponse>();
    expect(report.treasury.marketTax).toBeGreaterThanOrEqual(offer.tax);
  });

  it('refuses without the coins, and leaves all as it was', async () => {
    const { assetId } = await leaveHalf(costOf('mine'));
    const before = await alice.balances();
    const res = await alice.build({ ...mineAt(3, 0), buy: { maxCoins: 1_000_000 } });
    expect(code(res)).toBe('INSUFFICIENT_ASSETS');
    expect(await alice.balances()).toEqual(before);
    expect((await listing(assetId)).pressure).toBe(0);
  });

  it('takes from the store that the player pays from, and buys the rest', async () => {
    await earn();
    await give(t, worldId, alice, costOf('warehouse'));
    const store = (await alice.mustBuild({ buildingType: 'warehouse', x: 5, y: 5 })).building.id;
    t.clock.advanceHours(12);
    expect(
      (await alice.request('PUT', '/api/stores/paying', { goodsFrom: store })).statusCode,
    ).toBe(200);
    const res = await alice.build(mineAt(3, 0));
    // The store is empty, so all of it is missing, whatever the main inventory holds.
    expect(offerIn(res).goods).toEqual(costOf('mine'));
    const before = await alice.balances();
    await alice.mustBuild({ ...mineAt(3, 0), buy: { maxCoins: offerIn(res).coins } });
    expect(await alice.balances()).toMatchObject(before);
  });

  it('works for research as well', async () => {
    await earn();
    await give(t, worldId, alice, costOf('university'));
    await alice.mustBuild({ buildingType: 'university', x: 9, y: 3 });
    t.clock.advanceHours(12);
    const { assetId, short } = await leaveHalf(
      t.ctx.definitions.research.get('improved_mining')!.cost,
    );
    const start = (buy?: { maxCoins: number }) =>
      alice.request('POST', '/api/research/start', { researchId: 'improved_mining', buy });
    const asked = await start();
    expect(code(asked)).toBe('CAN_BUY_MATERIALS');
    expect(offerIn(asked).goods).toEqual({ [assetId]: short });
    expect((await start({ maxCoins: offerIn(asked).coins })).statusCode).toBe(201);
  });
});
