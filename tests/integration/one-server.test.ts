import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { assetBalances, createDatabase, holdLock } from '@vanguard/db';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { publishToPlayer } from '../../apps/server/src/realtime/publish';
import { inTurn } from '../../apps/server/src/world/queue';
import { addPlayer, capitalAt, GAME_WORLD_KEY, importGameWorld } from './helpers/game';
import { TEST_DATABASE_URL } from './helpers/database-url';
import { createTestApp, type TestApp } from './helpers/test-app';

/** One process owns the world: its turns, its lock and its live events (spec 4.3). */

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

/** Cuts the connections that hold a lock, as a restart of the database would. */
const cutLockHolders = () =>
  t.ctx.db.execute(sql`
    select pg_terminate_backend(pid) from pg_locks
    where locktype = 'advisory' and granted
      and database = (select oid from pg_database where datname = current_database())`);

describe('the lock of a world', () => {
  it('keeps a second server away', async () => {
    await expect(createTestApp({ WORLD_KEY: GAME_WORLD_KEY })).rejects.toThrow(
      'Another server is running this world',
    );
    const elsewhere = await createTestApp({ WORLD_KEY: 'another-world' });
    await elsewhere.close();
  });

  it('can be had once the holder is gone', async () => {
    const first = await holdLock(TEST_DATABASE_URL, 'test');
    expect(first).not.toBeNull();
    expect(await holdLock(TEST_DATABASE_URL, 'test')).toBeNull();
    const waiting = holdLock(TEST_DATABASE_URL, 'test', { waitMs: 5_000 });
    await first?.release();
    const second = await waiting;
    expect(second).not.toBeNull();
    await second?.release();
  });

  it('stops commands while it is lost, and goes on when it is back', async () => {
    await importGameWorld(t);
    const alice = await addPlayer(t, 'Alice');
    await alice.assets();

    // Somebody else waits in line, so they get the lock as soon as the server loses it.
    const other = createDatabase(TEST_DATABASE_URL, { maxConnections: 1 });
    // A query is only sent once somebody waits for it.
    const taken = Promise.resolve(
      other.db.execute(
        sql`select pg_advisory_lock(hashtextextended(${`world:${GAME_WORLD_KEY}`}, 0))`,
      ),
    );
    await vi.waitFor(async () => {
      const waiting = await t.ctx.db.execute(sql`
        select 1 from pg_locks where locktype = 'advisory' and not granted`);
      expect(waiting).toHaveLength(1);
    });
    await cutLockHolders();
    await taken;
    await vi.waitFor(async () => expect((await alice.build(capitalAt(5, 3))).statusCode).toBe(503));

    // They change the world, and the server must not go on with what it remembers.
    await other.db.update(assetBalances).set({ quantity: 7 });
    await other.close();
    await vi.waitFor(
      async () => expect((await alice.request('GET', '/api/assets')).statusCode).toBe(200),
      {
        timeout: 5_000,
        interval: 100,
      },
    );
    expect((await alice.balances()).iron).toBe(7);
  });
});

describe('live events', () => {
  it('are sent after the commit, and not at all if it fails', async () => {
    const heard: string[] = [];
    const stop = t.ctx.live.subscribe(({ payload }) => heard.push(JSON.stringify(payload)));
    const say = (message: string, fails: boolean) =>
      inTurn(t.ctx, async (tx) => {
        await publishToPlayer(tx, 'somebody', 'player.notification', { message });
        expect(heard.join()).not.toContain(message);
        if (fails) throw new Error('rolled back');
      });
    await say('happened', false);
    await expect(say('undone', true)).rejects.toThrow('rolled back');
    stop();
    expect(heard).toEqual(['{"message":"happened"}']);
  });

  it('cannot be published where nobody would send them', async () => {
    await expect(
      publishToPlayer(t.ctx.db, 'somebody', 'player.notification', { message: 'lost' }),
    ).rejects.toThrow('outside');
  });
});

it('pays the starting grant once, however many first requests come together', async () => {
  await importGameWorld(t);
  const alice = await addPlayer(t, 'Alice');
  await Promise.all([alice.assets(), alice.bank(), alice.assets(), alice.bank()]);
  const { iron } = await alice.balances();
  expect(iron).toBe(t.ctx.definitions.config.startingGrant.iron);
  expect(await verifyLedger(t.ctx.db)).toEqual([]);
});
