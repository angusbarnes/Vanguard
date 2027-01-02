import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { players, worldSettingChanges } from '@vanguard/db';
import type { WorldSettingsResponse } from '@vanguard/shared';
import { addPlayer, GAME_WORLD_KEY, importGameWorld, type TestPlayer } from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Settings an admin changes while the game runs (spec 22.5). */

let t: TestApp;
let admin: TestPlayer;
let bob: TestPlayer;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  await importGameWorld(t);
  admin = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, admin.id));
});

const read = async () =>
  (await admin.request('GET', '/api/admin/settings')).json<WorldSettingsResponse>();
const change = (changes: object, reason = 'Testing') =>
  admin.request('PUT', '/api/admin/settings', { changes, reason });
it('start at the defaults and keep a record of every change', async () => {
  const { settings, defaults } = await read();
  expect(settings).toEqual(defaults);

  expect((await change({ serverTariffPercent: 2 })).statusCode).toBe(200);
  expect((await change({ serverTariffPercent: 1, marketDrift: false })).statusCode).toBe(200);
  expect((await read()).settings).toEqual({
    ...defaults,
    serverTariffPercent: 1,
    marketDrift: false,
  });

  const history = await t.ctx.db.select().from(worldSettingChanges);
  expect(history).toHaveLength(3);
  expect(history.every((c) => c.changedBy === admin.id && c.reason === 'Testing')).toBe(true);
});

it('are for admins, within limits and with a reason', async () => {
  const asBob = await bob.request('PUT', '/api/admin/settings', {
    changes: { serverTariffPercent: 5 },
    reason: 'Greed',
  });
  expect(asBob.statusCode).toBe(403);
  for (const res of [
    await change({}),
    await change({ serverTariffPercent: -1 }),
    await change({ nonsense: 1 }),
    await change({ serverTariffPercent: 1 }, ''),
  ]) {
    expect(res.statusCode).toBe(400);
  }
  expect(await t.ctx.db.select().from(worldSettingChanges)).toEqual([]);
});
