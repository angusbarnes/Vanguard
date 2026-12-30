import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { players } from '@vanguard/db';
import {
  addPlayer,
  capitalAt,
  GAME_WORLD_KEY,
  importGameWorld,
  type TestPlayer,
} from './helpers/game';
import { createTestApp, type TestApp } from './helpers/test-app';

/** Named capitals (register G16). */

let t: TestApp;
let alice: TestPlayer;
let bob: TestPlayer;
let capital: string;

beforeAll(async () => {
  t = await createTestApp({ WORLD_KEY: GAME_WORLD_KEY });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  await importGameWorld(t);
  alice = await addPlayer(t, 'Alice');
  bob = await addPlayer(t, 'Bob');
  capital = (await alice.mustBuild(capitalAt(5, 5))).building.id;
});

const rename = (p: TestPlayer, name: string, id = capital) =>
  p.request('POST', `/api/buildings/${id}/name`, { name });
const nameSeenBy = async (p: TestPlayer) =>
  (await p.request('GET', `/api/buildings/${capital}`)).json().building.name;

it('starts without a name, and shows a new one to everybody', async () => {
  expect(await nameSeenBy(bob)).toBeNull();
  expect((await rename(alice, '  New   Troy ')).json().building.name).toBe('New Troy');
  expect(await nameSeenBy(bob)).toBe('New Troy');
  await rename(alice, '   ');
  expect(await nameSeenBy(bob)).toBeNull();
});

it('refuses rivals, other buildings and unsuitable names', async () => {
  expect((await rename(bob, 'Bobville')).statusCode).toBe(404);
  expect((await rename(alice, 'x'.repeat(25))).statusCode).toBe(400);
  expect((await rename(alice, 'line\u0007bell')).statusCode).toBe(400);
  const { building } = await alice.mustBuild({ buildingType: 'outpost', x: 7, y: 7 });
  expect((await rename(alice, 'Fort', building.id)).json().error.code).toBe('NOT_A_CAPITAL');
  expect(await nameSeenBy(alice)).toBeNull();
});

it('lets an administrator correct a name', async () => {
  await rename(alice, 'Rude Word');
  await t.ctx.db.update(players).set({ role: 'admin' }).where(eq(players.id, bob.id));
  expect((await rename(bob, 'Capital')).statusCode).toBe(200);
  expect(await nameSeenBy(alice)).toBe('Capital');
});
