import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { addPlayer, type TestPlayer } from './helpers/game';
import { createTestApp, sessionCookie, type TestApp } from './helpers/test-app';

let t: TestApp;
let alice: TestPlayer;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  alice = await addPlayer(t, 'Alice');
});

const pinsOf = async (p: TestPlayer) =>
  (await p.request('GET', '/api/preferences')).json().pinnedResources;
const pin = (p: TestPlayer, ...pinnedResources: string[]) =>
  p.request('PUT', '/api/preferences', { pinnedResources });

it('keeps pinned resources with the account', async () => {
  expect(await pinsOf(alice)).toEqual(['wood', 'iron', 'copper']);
  expect((await pin(alice, 'gold', 'fuel')).statusCode).toBe(200);
  const login = await t.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'Alice', password: 'secret1' },
  });
  const phone = await t.app.inject({
    method: 'GET',
    url: '/api/preferences',
    headers: { cookie: sessionCookie(login) },
  });
  expect(phone.json()).toEqual({ pinnedResources: ['gold', 'fuel'] });
  expect(await pinsOf(await addPlayer(t, 'Bob'))).toEqual(['wood', 'iron', 'copper']);
  expect((await pin(alice)).statusCode).toBe(200);
  expect(await pinsOf(alice)).toEqual([]);
});

it('refuses what cannot be pinned', async () => {
  for (const ids of [
    ['infantry'],
    ['nonsense'],
    ['iron', 'iron'],
    ['wood', 'iron', 'gold', 'fuel'],
  ]) {
    expect((await pin(alice, ...ids)).statusCode).toBe(400);
  }
  const anonymous = await t.app.inject({ method: 'GET', url: '/api/preferences' });
  expect(anonymous.statusCode).toBe(401);
});
