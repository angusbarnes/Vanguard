import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildings, players } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import {
  AUTOMATIC,
  type Army,
  type BankAccount,
  type CreateTradeRequest,
  type EconomyResponse,
  type TransactionsResponse,
} from '@vanguard/shared';
import { getSystemAccountId } from '../../apps/server/src/assets/accounts';
import { postTransaction } from '../../apps/server/src/assets/ledger';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import * as seeds from '../../apps/server/src/battles/seeds';
import { inTurn } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  runWorker,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Money, accounts, raids on banks and the server tariff (spec 9.8). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let bob: TestPlayer;
/** Bob's bank at (26, 3). */
let bank: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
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
    await player.balances();
    await give(player, { wood: 9000, iron: 9000, copper: 9000, gold: 9000 });
  }
  // Far enough from the bank for others to build near that.
  await bob.mustBuild(capitalAt(20, 16));
  bank = await place(bob, 'bank', 26, 3);
  t.clock.advanceHours(3);
  await work();
});
afterEach(async () => {
  vi.restoreAllMocks();
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});

const money = () => t.ctx.definitions.config.money;
const work = () => runWorker(t, worldId);
const code = (res: { json: () => { error?: { code: string } } }) => res.json().error?.code;
const place = async (player: TestPlayer, buildingType: string, x: number, y: number) =>
  (await player.mustBuild({ buildingType, x, y })).building.id;
async function give(player: TestPlayer, assets: Record<string, number>) {
  const res = await bob.request('POST', '/api/admin/assets/adjust', {
    playerId: player.id,
    assets,
    reason: 'setup',
  });
  if (res.statusCode !== 200) throw new Error(res.body);
}
const own = async (player: TestPlayer): Promise<BankAccount> =>
  (await player.bank()).accounts.find((a) => a.building === null)!;
const inBank = async (player: TestPlayer, id: string): Promise<BankAccount> =>
  (await player.bank()).accounts.find((a) => a.building?.id === id)!;
const move = (player: TestPlayer, fromId: string, toId: string, amount: number) =>
  player.request('POST', '/api/bank/transfers', { fromId, toId, amount });
const choose = (player: TestPlayer, accountId: string | typeof AUTOMATIC) =>
  player.request('PUT', '/api/bank/paying', { accountId });
const settings = (changes: object) =>
  bob.request('PUT', '/api/admin/settings', { changes, reason: 'a test' });

/** Puts coins into Bob's bank, and nothing anywhere else. */
async function fillBank(amount: number) {
  await give(bob, { coins: amount });
  const res = await move(bob, (await own(bob)).id, (await inBank(bob, bank)).id, amount);
  expect(res.statusCode).toBe(200);
}

async function stock(buildingId: string, assets: Record<string, number>) {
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

/** Alice's army of this, next to her barracks, a few tiles from the bank. */
async function army(units: Record<string, number>): Promise<Army> {
  const camp = await place(alice, 'barracks', 22, 3);
  t.clock.advanceHours(2);
  await stock(camp, units);
  const res = await alice.request('POST', '/api/armies', {
    from: { type: 'building', id: camp },
    units,
  });
  if (res.statusCode !== 201) throw new Error(res.body);
  return res.json().army;
}
const order = (a: Army, name: string, payload: object = {}) =>
  alice.request('POST', `/api/armies/${a.id}/${name}`, payload);

describe('accounts', () => {
  it('has one for every player and one per bank, and moves money between them at once', async () => {
    expect((await alice.bank()).accounts).toMatchObject([
      { building: null, balance: 0, limit: money().defaultLimit, paying: true, frozen: false },
    ]);
    await give(bob, { coins: 1000 });
    const [first, second] = (await bob.bank()).accounts;
    expect(second).toMatchObject({
      building: { id: bank, x: 26, y: 3 },
      balance: 0,
      paying: false,
    });

    expect(code(await move(bob, first!.id, second!.id, 1001))).toBe('INSUFFICIENT_ASSETS');
    expect(code(await move(alice, first!.id, second!.id, 1))).toBe('ACCOUNT_NOT_FOUND');
    expect((await move(bob, first!.id, second!.id, 700)).statusCode).toBe(200);
    expect((await own(bob)).balance).toBe(300);
    expect((await inBank(bob, bank)).balance).toBe(700);

    await give(bob, { coins: money().defaultLimit });
    expect(code(await move(bob, second!.id, first!.id, 700))).toBe('ACCOUNT_FULL');
    expect(await bob.coins()).toBe(1000 + money().defaultLimit); // The rest went into the bank.
  });

  it('has no account in a bank that is not finished', async () => {
    await place(bob, 'bank', 20, 3);
    expect((await bob.bank()).accounts).toHaveLength(2);
    t.clock.advanceHours(3);
    expect((await bob.bank()).accounts).toHaveLength(3);
  });

  it('pays from the chosen account only, and is paid into it while there is room', async () => {
    await fillBank(10_000);
    const buy = { side: 'buy', assetId: 'iron', quantity: 10 } as const;
    const sell = { side: 'sell', assetId: 'iron', quantity: 100 } as const;
    const trade = (body: object) => bob.request('POST', '/api/market/orders', body);
    const sold = (await trade(sell)).json().coins as number;
    expect((await own(bob)).balance).toBe(sold);

    const { id } = await inBank(bob, bank);
    expect((await choose(bob, id)).json().accounts[0]).toMatchObject({ id, paying: true });
    expect(code(await choose(alice, id))).toBe('ACCOUNT_NOT_FOUND');
    const paid = (await trade(buy)).json().coins as number;
    expect((await inBank(bob, bank)).balance).toBe(10_000 - paid);
    expect((await own(bob)).balance).toBe(sold);

    // Not enough in the chosen one, whatever there is in the others.
    const mine = await own(bob);
    await choose(bob, mine.id);
    await move(bob, mine.id, id, mine.balance - 5);
    const costly = await trade(buy);
    expect(code(costly)).toBe('INSUFFICIENT_ASSETS');
  });

  it('pays from the fullest account and then the next, if the player leaves it to the game', async () => {
    const sale = { side: 'sell', assetId: 'iron', quantity: 100 };
    await bob.request('POST', '/api/market/orders', sale); // So that there is some to buy.
    await move(bob, (await own(bob)).id, (await inBank(bob, bank)).id, (await own(bob)).balance);
    await fillBank(10_000);
    await give(bob, { coins: 200 });
    const mine = await own(bob);
    const vault = await inBank(bob, bank);
    await choose(bob, vault.id);
    const automatic = (await choose(bob, AUTOMATIC)).json();
    expect(automatic).toMatchObject({
      automatic: true,
      accounts: [
        { id: mine.id, paying: true },
        { id: vault.id, paying: true },
      ],
    });
    const buy = (quantity: number) =>
      bob.request('POST', '/api/market/orders', { side: 'buy', assetId: 'iron', quantity });
    const paid = (await buy(10)).json().coins as number;
    expect((await inBank(bob, bank)).balance).toBe(vault.balance - paid);
    expect((await own(bob)).balance).toBe(200);

    // More than the bank holds: the own account pays the rest.
    const before = await bob.coins();
    const held = (await inBank(bob, bank)).balance;
    const offer = { offer: { goods: { coins: held + 90 } }, request: { goods: { iron: 1 } } };
    await place(bob, 'trading_post', 22, 10);
    t.clock.advanceHours(3);
    await work();
    const { id } = (await bob.request('POST', '/api/trades', offer)).json().trade;
    expect((await inBank(bob, bank)).balance).toBe(0);
    expect((await own(bob)).balance).toBe(110);
    // All of it comes back into the one that gave the most.
    expect((await bob.request('POST', `/api/trades/${id}/cancel`)).statusCode).toBe(200);
    expect((await inBank(bob, bank)).balance).toBe(held + 90);
    expect(await bob.coins()).toBe(before);

    const tooMuch = { ...offer, offer: { goods: { coins: before + 1 } } };
    expect(code(await bob.request('POST', '/api/trades', tooMuch))).toBe('INSUFFICIENT_ASSETS');

    // A choice of one account ends it.
    expect((await choose(bob, vault.id)).json()).toMatchObject({
      automatic: false,
      accounts: [
        { id: vault.id, paying: true },
        { id: mine.id, paying: false },
      ],
    });
  });

  it('goes round a frozen bank when it pays from any account', async () => {
    await place(bob, 'trading_post', 22, 10);
    t.clock.advanceHours(3);
    await work();
    await fillBank(10_000);
    await give(bob, { coins: 5000 });
    await t.edit((db) =>
      db.update(buildings).set({ damagedAt: new Date() }).where(eq(buildings.id, bank)),
    );
    const offer = (coins: number) =>
      bob.request('POST', '/api/trades', {
        offer: { goods: { coins } },
        request: { goods: { iron: 1 } },
      });
    await choose(bob, (await inBank(bob, bank)).id);
    expect(code(await offer(600))).toBe('ACCOUNT_FROZEN');
    await choose(bob, AUTOMATIC);
    expect(code(await offer(5001))).toBe('INSUFFICIENT_ASSETS');
    expect((await offer(600)).statusCode).toBe(200);
    expect((await own(bob)).balance).toBe(4400);
    expect((await inBank(bob, bank)).balance).toBe(10_000);
  });

  it('refuses a sale when every account is full', async () => {
    await give(bob, { coins: money().defaultLimit });
    const { limit, id } = await inBank(bob, bank);
    await give(bob, { coins: limit });
    expect((await inBank(bob, bank)).id).toBe(id);
    const res = await bob.request('POST', '/api/market/orders', {
      side: 'sell',
      assetId: 'iron',
      quantity: 10,
    });
    expect(code(res)).toBe('ACCOUNTS_FULL');
  });
});

describe('a raid on a bank', () => {
  it('takes half in all, in proportion to the damage, and freezes the rest', async () => {
    await fillBank(100_000);
    const attackers = await army({ infantry: 60 });
    const before = (await inBank(bob, bank)).id;
    await order(attackers, 'attack', { buildingId: bank });
    const frozen = async () => (await inBank(bob, bank)).frozen;
    expect(await frozen()).toBe(false);
    for (let i = 0; i < 200 && !(await frozen()); i++) {
      t.clock.advanceHours(1 / 60);
      await work();
    }
    // They are there, and have not done anything yet.
    expect(await inBank(bob, bank)).toMatchObject({ balance: 100_000, frozen: true });
    expect(code(await move(bob, before, (await own(bob)).id, 1))).toBe('ACCOUNT_FROZEN');
    await choose(bob, before);
    const sale = { side: 'sell', assetId: 'iron', quantity: 10 };
    await bob.request('POST', '/api/market/orders', sale);
    expect((await own(bob)).balance).toBeGreaterThan(0); // Sales go round it.

    for (let i = 0; i < 60 && (await alice.coins()) === 0; i++) {
      t.clock.advanceHours(1 / 60);
      await work();
    }
    const taken = await alice.coins();
    expect(taken).toBeGreaterThan(0);
    expect(taken).toBeLessThan(50_000);
    expect((await inBank(bob, bank)).balance).toBe(100_000 - taken);

    await order(attackers, 'stop');
    expect(await frozen()).toBe(true); // Until it is repaired.
    await order(attackers, 'attack', { buildingId: bank });
    t.clock.advanceHours(3);
    await work();
    expect((await bob.bank()).accounts).toHaveLength(1);
    expect(Math.abs((await alice.coins()) - 50_000)).toBeLessThan(50);
    expect((await bob.bank()).accounts[0]).toMatchObject({ building: null, paying: true });
  });

  it('leaves what the attacker has no room for, and that is lost with the bank', async () => {
    await fillBank(100_000);
    const room = 20_000;
    await give(alice, { coins: money().defaultLimit - room });
    const attackers = await army({ infantry: 60 });
    await order(attackers, 'attack', { buildingId: bank });
    t.clock.advanceHours(4);
    await work();
    expect(await alice.coins()).toBe(money().defaultLimit);
    expect(await bob.coins()).toBe(0);
  });

  it('yields nothing to guns at a distance', async () => {
    await fillBank(100_000);
    await give(alice, { shells: 500 });
    const guns = await army({ siege_howitzer: 20 });
    const res = await order(guns, 'bombard', { target: { kind: 'building', id: bank } });
    expect(res.statusCode).toBe(200);
    for (let i = 0; i < 48 && (await bob.bank()).accounts.length > 1; i++) {
      t.clock.advanceHours(1);
      await work();
    }
    expect(await alice.coins()).toBe(0);
    expect((await bob.bank()).accounts).toHaveLength(1);
  });
});

describe('the server tariff', () => {
  it('takes nothing by default, and then the same part of everything once per real day', async () => {
    await give(bob, { coins: 1000 });
    await move(bob, (await own(bob)).id, (await inBank(bob, bank)).id, 800);
    await give(alice, { coins: 500 });
    t.clock.advanceHours(24);
    await work();
    expect(await bob.coins()).toBe(1000);

    // The world stands still, which makes no difference to it.
    await bob.request('PUT', '/api/admin/clock', { paused: true });
    await settings({ serverTariffPercent: 50 });
    t.clock.advanceHours(24);
    await work();
    expect((await inBank(bob, bank)).balance).toBe(300); // The fullest pays first.
    expect((await own(bob)).balance).toBe(200);
    expect(await alice.coins()).toBe(250);
    await work();
    expect(await bob.coins()).toBe(500);

    // The worker sleeps through two days, the second of them without a tariff.
    t.clock.advanceHours(24);
    await settings({ serverTariffPercent: 0 });
    t.clock.advanceHours(24);
    await work();
    expect(await bob.coins()).toBe(250);
    expect(await alice.coins()).toBe(125);

    // The history says so, one by one and by day.
    const { transactions } = (
      await alice.request('GET', '/api/assets/transactions')
    ).json<TransactionsResponse>();
    const taken = transactions.filter((x) => x.type === 'SERVER_TARIFF');
    expect(taken.map((x) => x.changes)).toEqual([{ coins: -125 }, { coins: -250 }]);
    expect(taken[0]!.description).toContain('Server Tax');

    const report = (await bob.request('GET', '/api/admin/economy')).json<EconomyResponse>();
    expect(report.supply).toBe(375);
    // What the server takes, it keeps: nothing is destroyed.
    expect(report.days[0]).toMatchObject({ created: 1500, destroyed: 0, tariff: 1125 });
    expect(report.treasury).toEqual({ coins: 1125, tariffs: 1125, marketTax: 0 });
    expect((await alice.request('GET', '/api/admin/economy')).statusCode).toBe(403);
  });
});

describe('a trade', () => {
  beforeEach(async () => {
    await alice.mustBuild(capitalAt(5, 3));
    await place(alice, 'trading_post', 7, 3);
    await place(bob, 'trading_post', 22, 10);
    t.clock.advanceHours(3);
    await work();
  });
  const offer = async (player: TestPlayer, body: CreateTradeRequest) =>
    player.request('POST', '/api/trades', body);

  it('moves coins from account to account at once, while goods travel', async () => {
    await give(alice, { coins: 1000 });
    const made = await offer(bob, {
      offer: { goods: { iron: 50 } },
      request: { goods: { coins: 400 } },
    });
    await choose(bob, (await inBank(bob, bank)).id); // The offer keeps the account it was made with.
    const { id } = made.json().trade;
    const res = await alice.request('POST', `/api/trades/${id}/accept`, {});
    expect(res.statusCode).toBe(200);
    expect(await alice.coins()).toBe(600);
    expect((await own(bob)).balance).toBe(400);
    expect((await alice.request('GET', '/api/convoys')).json().convoys).toHaveLength(1);
  });

  it('gives offered coins back, into the account they came from', async () => {
    await fillBank(1000);
    await choose(bob, (await inBank(bob, bank)).id);
    const body = { offer: { goods: { coins: 600 } }, request: { goods: { iron: 5 } } };
    expect(code(await offer(alice, body))).toBe('INSUFFICIENT_ASSETS');
    const { id } = (await offer(bob, body)).json().trade;
    expect(await bob.coins()).toBe(400);
    await choose(bob, (await own(bob)).id);
    expect((await bob.request('POST', `/api/trades/${id}/cancel`)).statusCode).toBe(200);
    expect((await inBank(bob, bank)).balance).toBe(1000);
  });

  it('hands over a bank only when it is empty, with a new account', async () => {
    await fillBank(1000);
    const body = { toPlayerId: alice.id, offer: { buildingIds: [bank] }, request: {} };
    expect(code(await offer(bob, body))).toBe('BANK_NOT_EMPTY');
    await move(bob, (await inBank(bob, bank)).id, (await own(bob)).id, 1000);
    const { id } = (await offer(bob, body)).json().trade;
    const res = await alice.request('POST', `/api/trades/${id}/accept`, {});
    expect(res.statusCode).toBe(200);
    expect((await bob.bank()).accounts).toHaveLength(1);
    expect(await inBank(alice, bank)).toMatchObject({ balance: 0, frozen: false });
  });
});
