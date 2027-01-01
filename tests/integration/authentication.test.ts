import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { players, sessions } from '@vanguard/db';
import { createTestApp, sessionCookie, type TestApp } from './helpers/test-app';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

const register = (username: string, password = 'secret1') =>
  t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password } });

const login = (username: string, password = 'secret1') =>
  t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } });

const me = (cookie?: string) =>
  t.app.inject({ method: 'GET', url: '/api/auth/me', headers: cookie ? { cookie } : {} });

describe('registration', () => {
  it('creates a player, starts a session and returns the player', async () => {
    const res = await register('Commander');
    expect(res.statusCode).toBe(201);
    expect(res.json().player).toMatchObject({
      username: 'Commander',
      displayName: 'Commander',
      role: 'player',
      colour: 1,
    });

    const cookie = res.cookies.find((c) => c.name === 'vanguard_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');

    const meRes = await me(sessionCookie(res));
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().player.username).toBe('Commander');
  });

  it('gives every player another colour, also when many register at once', async () => {
    const all = await Promise.all(['anna', 'ben', 'cleo', 'dan'].map((name) => register(name)));
    expect(all.map((r) => r.json().player.colour).sort()).toEqual([1, 2, 3, 4]);
    expect((await register('Anna')).statusCode).toBe(409);
    expect((await register('eve')).json().player.colour).toBe(5);
  });

  it('stores passwords in the configured scheme (plain in development)', async () => {
    await register('plainuser', 'hunter22');
    const [row] = await t.ctx.db.select().from(players).where(eq(players.username, 'plainuser'));
    expect(row?.passwordHash).toBe('plain$hunter22');
  });

  it('can hash passwords with scrypt when configured', async () => {
    const hashed = await createTestApp({ PASSWORD_SCHEME: 'scrypt', WORLD_KEY: 'another-world' });
    try {
      await hashed.app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'hasheduser', password: 'hunter22' },
      });
      const [row] = await t.ctx.db.select().from(players).where(eq(players.username, 'hasheduser'));
      expect(row?.passwordHash).toMatch(/^scrypt\$/);
      expect((await login('hasheduser', 'hunter22')).statusCode).toBe(200);
    } finally {
      await hashed.close();
    }
  });

  it('rejects usernames that differ only by case', async () => {
    expect((await register('Bob')).statusCode).toBe(201);
    const res = await register('bob');
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('USERNAME_TAKEN');
  });

  it('allows only one of two simultaneous registrations of the same name', async () => {
    const results = await Promise.all([register('racer'), register('Racer'), register('RACER')]);
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([201, 409, 409]);
  });

  it('returns field-level validation errors', async () => {
    const res = await register('a b', '1');
    expect(res.statusCode).toBe(400);
    const { error } = res.json();
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(error.fields)).toEqual(expect.arrayContaining(['username', 'password']));
  });
});

describe('login and sessions', () => {
  beforeEach(async () => {
    await register('Alice', 'correct-pw');
  });

  it('logs in case-insensitively', async () => {
    const res = await login('alice', 'correct-pw');
    expect(res.statusCode).toBe(200);
    expect(res.json().player.username).toBe('Alice');
    expect((await me(sessionCookie(res))).statusCode).toBe(200);
  });

  it('gives the same error for a wrong password and an unknown user', async () => {
    const wrongPassword = await login('Alice', 'nope-nope');
    const unknownUser = await login('Nobody', 'nope-nope');
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownUser.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownUser.json());
  });

  it('rejects requests without a valid session', async () => {
    expect((await me()).statusCode).toBe(401);
    expect((await me('vanguard_session=forged')).statusCode).toBe(401);
  });

  it('logout revokes only that session', async () => {
    const a = sessionCookie(await login('Alice', 'correct-pw'));
    const b = sessionCookie(await login('Alice', 'correct-pw'));

    const out = await t.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: a },
    });
    expect(out.statusCode).toBe(204);

    expect((await me(a)).statusCode).toBe(401);
    expect((await me(b)).statusCode).toBe(200);
  });

  it('rejects expired sessions', async () => {
    const cookie = sessionCookie(await login('Alice', 'correct-pw'));
    await t.ctx.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await me(cookie)).statusCode).toBe(401);
  });

  it('blocks suspended players, including their existing sessions', async () => {
    const cookie = sessionCookie(await login('Alice', 'correct-pw'));
    await t.ctx.db
      .update(players)
      .set({ status: 'suspended' })
      .where(eq(players.username, 'Alice'));

    expect((await me(cookie)).statusCode).toBe(401);
    const res = await login('Alice', 'correct-pw');
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('records the last login time', async () => {
    await login('Alice', 'correct-pw');
    const [row] = await t.ctx.db.select().from(players).where(eq(players.username, 'Alice'));
    expect(row?.lastLoginAt).toBeInstanceOf(Date);
  });
});

describe('health', () => {
  it('reports the database as reachable', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.json()).toEqual({ status: 'ok', database: 'ok' });
  });
});
