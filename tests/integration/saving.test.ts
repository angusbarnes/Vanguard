import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildings, worlds } from '@vanguard/db';
import { verifyLedger } from '../../apps/server/src/assets/verify';
import { publishToPlayer } from '../../apps/server/src/realtime/publish';
import { processDueTimers } from '../../apps/server/src/scheduler/processor';
import { changeRow, memoryOf } from '../../apps/server/src/world/memory';
import { readWorld, runRoutine, saveWorld } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  collectorAt,
  GAME_WORLD_KEY,
  importGameWorld,
  mineAt,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** What the world does by itself is saved a little later (spec 4.4). */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let mine: string;
let hut: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY, SAVE_INTERVAL_MS: '60000' });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  worldId = await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  await alice.mustBuild(capitalAt(5, 3));
  hut = await collectorAt(t, alice, 2, 2);
  mine = (await alice.mustBuild(mineAt(2, 0))).building.id;
  t.clock.advanceHours(3);
  await work(); // Building it was an event, so that has been saved.
});

const work = () => processDueTimers(t.ctx, worldId);
/** What the mine has brought to the hut. */
const ironNow = async () =>
  (await alice.buildings()).buildings.find((b) => b.id === hut)?.contents.iron ?? 0;
/** What the database says about the last collection. */
const stored = async () => {
  const [row] = await t.ctx.db.select().from(buildings).where(eq(buildings.id, mine));
  return row!.lastProductionAt?.getTime();
};
const inMemory = () =>
  readWorld(t.ctx, async () => memoryOf(t.ctx.db).buildings.get(mine)!.lastProductionAt?.getTime());
/** The server is gone, with everything that it had not saved. */
const crash = () => t.ctx.memory.forget();

describe('a collection', () => {
  it('is in memory first, and saved later with everything else', async () => {
    await saveWorld(t.ctx);
    const before = await stored();
    t.clock.advanceHours(2);
    await work();
    expect(await inMemory()).toBeGreaterThan(before!);
    expect(await stored()).toBe(before);
    await saveWorld(t.ctx);
    expect(await stored()).toBe(await inMemory());
    expect(await t.ctx.memory.compare(t.ctx.db)).toEqual([]);
    expect(await verifyLedger(t.ctx.db)).toEqual([]);
  });

  it('happens again after a crash, in the same way', async () => {
    await saveWorld(t.ctx);
    t.clock.advanceHours(2);
    await work();
    const [iron, collectedAt] = [await ironNow(), await inMemory()];
    crash();
    expect(await inMemory()).toBeLessThan(collectedAt!);
    await work();
    expect(await inMemory()).toBe(collectedAt);
    expect(await ironNow()).toBe(iron);
    await saveWorld(t.ctx);
    expect(await verifyLedger(t.ctx.db)).toEqual([]);
  });

  it('is saved with the next command, so that what a player did cannot be lost', async () => {
    t.clock.advanceHours(2);
    await work();
    await alice.mustBuild(mineAt(25, 0));
    const iron = await ironNow();
    crash();
    expect(await ironNow()).toBe(iron);
  });

  it('is still to be saved after a command that was refused', async () => {
    t.clock.advanceHours(2);
    await work();
    const iron = await ironNow();
    expect(iron).toBeGreaterThan(0);
    await alice.request('POST', `/api/buildings/${mine}/repair`);
    expect(t.ctx.memory.hasUnsaved).toBe(true);
    await saveWorld(t.ctx);
    crash();
    expect(await ironNow()).toBe(iron);
  });

  it('happens again if it could not be saved', async () => {
    await saveWorld(t.ctx);
    t.clock.advanceHours(2);
    await work();
    const iron = await ironNow();
    const broken = vi.spyOn(t.ctx.db, 'transaction').mockRejectedValueOnce(new Error('No disk'));
    await expect(saveWorld(t.ctx)).rejects.toThrow('No disk');
    broken.mockRestore();
    await work();
    expect(await ironNow()).toBe(iron);
  });
});

describe('something routine', () => {
  const rows = () => t.ctx.db.select().from(worlds).where(eq(worlds.id, worldId));
  const routine = (change: Parameters<typeof runRoutine>[1]) =>
    t.ctx.queue.run(() => runRoutine(t.ctx, change));

  it('is saved at once if a player was told what happened', async () => {
    await saveWorld(t.ctx);
    const at = new Date('2031-01-01T00:00:00Z');
    await routine(async (tx) => {
      changeRow(tx, worlds, worldId, { nextTariffAt: at });
      await publishToPlayer(tx, alice.id, 'player.assets.changed', { balances: {} });
    });
    expect((await rows())[0]!.nextTariffAt).not.toEqual(at);
    await routine((tx) =>
      publishToPlayer(tx, alice.id, 'player.notification', { message: 'Something happened.' }),
    );
    expect((await rows())[0]!.nextTariffAt).toEqual(at);
  });

  it('starts again with a transaction if it needs the database', async () => {
    let times = 0;
    await routine(async (tx) => {
      times++;
      changeRow(tx, worlds, worldId, { name: `Attempt ${times}` });
      await tx.select().from(worlds);
    });
    expect(times).toBe(2);
    expect((await rows())[0]!.name).toBe('Attempt 2');
  });

  it('is taken back when it fails', async () => {
    const failed = routine(async (tx) => {
      changeRow(tx, worlds, worldId, { name: 'Never' });
      throw new Error('A bug');
    });
    await expect(failed).rejects.toThrow('A bug');
    const name = await readWorld(t.ctx, async () => memoryOf(t.ctx.db).worlds.get(worldId)!.name);
    expect(name).not.toBe('Never');
  });
});

it('the server saves before it stops', async () => {
  // Another server, which has all worlds in memory as well.
  const other = await createTestApp({ WORLD_KEY: 'another', SAVE_INTERVAL_MS: '60000' });
  await other.ctx.queue.run(() =>
    runRoutine(other.ctx, async (tx) => {
      changeRow(tx, worlds, worldId, { name: 'Before it stopped' });
    }),
  );
  await other.close();
  const [row] = await t.ctx.db.select().from(worlds).where(eq(worlds.id, worldId));
  expect(row!.name).toBe('Before it stopped');
  t.ctx.memory.forget();
});
