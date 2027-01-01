import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildings, players, worlds } from '@vanguard/db';
import { AppError } from '../../apps/server/src/api/errors';
import { getGameTime } from '../../apps/server/src/clock/service';
import { loadBuildings } from '../../apps/server/src/buildings/records';
import { runInWorld } from '../../apps/server/src/world/commands';
import { withoutServer } from '../../apps/server/src/world/lock';
import { memoryOf, remember } from '../../apps/server/src/world/memory';
import { inTurn, readWorld } from '../../apps/server/src/world/queue';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/**
 * The world in memory (spec 4.4). That it equals the database after every turn is
 * checked in all integration tests, by `createTestApp`.
 */

let t: TestApp;
let worldId: string;
let alice: TestPlayer;
let capital: string;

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
  capital = (await alice.mustBuild(capitalAt(5, 3))).building.id;
});

const nameNow = () =>
  readWorld(t.ctx, async () => (await loadBuildings(t.ctx.db, { id: capital }))[0]?.name);
const rename = (name: string, then: () => void = () => undefined) =>
  inTurn(t.ctx, async (tx) => {
    await remember(
      tx,
      buildings,
      tx.update(buildings).set({ name }).where(eq(buildings.id, capital)).returning(),
    );
    expect((await loadBuildings(tx, { id: capital }))[0]?.name).toBe(name);
    then();
  });

describe('a turn that fails', () => {
  it('is taken back without reading the world again when it was refused', async () => {
    await rename('First');
    const load = vi.spyOn(t.ctx.memory, 'forget');
    const refused = rename('Second', () => {
      throw new AppError(409, 'NO', 'No.');
    });
    await expect(refused).rejects.toThrow('No.');
    expect(load).not.toHaveBeenCalled();
    expect(await nameNow()).toBe('First');
    load.mockRestore();
  });

  it('makes the next one read the world again when nobody knows what happened', async () => {
    await rename('First');
    const forget = vi.spyOn(t.ctx.memory, 'forget');
    const broken = rename('Second', () => {
      throw new Error('A bug');
    });
    await expect(broken).rejects.toThrow('A bug');
    expect(forget).toHaveBeenCalledOnce();
    expect(await nameNow()).toBe('First');
    forget.mockRestore();
  });

  it('trusts the database when the commit itself failed', async () => {
    const transaction = t.ctx.db.transaction.bind(t.ctx.db);
    const spy = vi.spyOn(t.ctx.db, 'transaction').mockImplementationOnce(async (work, config) => {
      await transaction(work, config);
      throw new Error('The connection broke before the answer came');
    });
    await expect(rename('Committed all the same')).rejects.toThrow('broke');
    spy.mockRestore();
    expect(await nameNow()).toBe('Committed all the same');
  });
});

it('keeps what was overdue, even if the command that found it is refused', async () => {
  const before = await t.ctx.db.select().from(worlds);
  await t.edit((db) =>
    db
      .update(buildings)
      .set({
        damagedAt: t.clock.now(),
        health: 1,
        repairStartedAt: t.clock.now(),
        repairCompletesAt: t.clock.now(),
      })
      .where(eq(buildings.id, capital)),
  );
  t.clock.advanceHours(1);
  const refused = runInWorld(t.ctx, worldId, async () => {
    throw new AppError(409, 'NO', 'No.');
  });
  await expect(refused).rejects.toThrow('No.');
  const [row] = await t.ctx.db.select().from(buildings).where(eq(buildings.id, capital));
  expect(row?.damagedAt).toBeNull();
  const [after] = await t.ctx.db.select().from(worlds);
  expect(after?.militaryUpdatedAt).not.toEqual(before[0]?.militaryUpdatedAt);
});

it('can only be read and changed in a turn', async () => {
  await expect(getGameTime(t.ctx, t.ctx.db, worldId)).rejects.toThrow('in a turn');
  await readWorld(t.ctx, async () => {
    const memory = memoryOf(t.ctx.db);
    expect(() => memory.buildings.remove(capital)).toThrow('in a turn');
    const [building] = await loadBuildings(t.ctx.db, { id: capital });
    expect(() => (building!.health = 0)).toThrow();
  });
});

it('makes readers wait for the turn that is running', async () => {
  let finish = () => {};
  const halfway = new Promise<void>((resolve) => (finish = resolve));
  const turn = inTurn(t.ctx, async (tx) => {
    const set = { name: 'Not yet' };
    await remember(tx, buildings, tx.update(buildings).set(set).returning());
    await halfway;
    throw new AppError(409, 'NO', 'No.');
  });
  const seen = alice.buildings();
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish();
  await expect(turn).rejects.toThrow('No.');
  expect((await seen).buildings[0]?.name).not.toBe('Not yet');
});

it('can be compared with the database by an admin, and is then put right', async () => {
  const verify = async () => {
    const res = await alice.request('POST', '/api/admin/world/verify');
    return [res.statusCode, res.json().differences?.length];
  };
  expect(await verify()).toEqual([403, undefined]);
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, alice.id));
  expect(await verify()).toEqual([200, 0]);
  await t.ctx.db.update(buildings).set({ name: 'Behind its back' });
  expect(await verify()).toEqual([200, 1]);
  expect(await nameNow()).toBe('Behind its back');
});

it('is out of reach for tools while a server runs', async () => {
  const work = vi.fn();
  await expect(withoutServer(t.ctx.config, work)).rejects.toThrow('Stop it first');
  expect(work).not.toHaveBeenCalled();
});

it('is read once more if it was given up while it was being read', async () => {
  t.ctx.memory.forget();
  const transaction = t.ctx.db.transaction.bind(t.ctx.db);
  const spy = vi.spyOn(t.ctx.db, 'transaction').mockImplementationOnce(async (work, config) => {
    const result = await transaction(work, config);
    await t.edit((db) => db.update(buildings).set({ name: 'Changed meanwhile' }));
    return result;
  });
  expect(await nameNow()).toBe('Changed meanwhile');
  spy.mockRestore();
});
