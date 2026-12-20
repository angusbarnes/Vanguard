import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { SessionReadyPayload } from '@vanguard/shared';
import { createTestApp, sessionCookie, type TestApp } from './helpers/test-app';

let t: TestApp;
let baseUrl: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  t = await createTestApp();
  await t.app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = t.app.server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

function open(cookie?: string): Socket {
  const socket = connect(baseUrl, {
    transports: ['websocket'],
    extraHeaders: cookie ? { cookie } : {},
    reconnection: false,
  });
  sockets.push(socket);
  return socket;
}

async function registerAndGetCookie(username: string): Promise<string> {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'secret1' },
  });
  return sessionCookie(res);
}

describe('realtime connection', () => {
  it('authenticates with the session cookie and sends session.ready', async () => {
    const cookie = await registerAndGetCookie('Sockets');
    const socket = open(cookie);
    const payload = await new Promise<SessionReadyPayload>((resolve, reject) => {
      socket.once('session.ready', resolve);
      socket.once('connect_error', reject);
    });
    expect(payload.player.username).toBe('Sockets');
    expect(Number.isNaN(Date.parse(payload.serverTime))).toBe(false);
  });

  it('refuses connections without a session', async () => {
    const socket = open();
    const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
    expect(error.message).toBe('UNAUTHENTICATED');
  });

  it('disconnects the socket when its session logs out', async () => {
    const cookie = await registerAndGetCookie('Leaver');
    const socket = open(cookie);
    await new Promise((resolve) => socket.once('session.ready', resolve));

    const disconnected = new Promise<string>((resolve) => socket.once('disconnect', resolve));
    await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(await disconnected).toBe('io server disconnect');
  });
});
