import { SESSION_COOKIE_NAME } from '@vanguard/shared';
import { loadConfig } from '../config';

/**
 * `pnpm world:verify`: has the running server compare its memory with the
 * database. It logs in as the administrator that `pnpm db:seed` creates.
 */
const { API_HOST, API_PORT } = loadConfig();

async function post(path: string, body: object, cookie = ''): Promise<Response> {
  const response = await fetch(`http://${API_HOST}:${API_PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`${path} answered ${response.status}: ${await response.text()}`);
  return response;
}

try {
  const login = await post('/api/auth/login', {
    username: process.env.SEED_ADMIN_USERNAME ?? 'admin',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'admin123',
  });
  const session = login.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  const cookie = session?.split(';')[0] ?? '';
  const answer = await post('/api/admin/world/verify', {}, cookie);
  const { differences } = (await answer.json()) as { differences: string[] };
  await post('/api/auth/logout', {}, cookie);
  if (differences.length === 0) {
    console.log('World OK: the memory of the server matches the database.');
  } else {
    console.error(`${differences.length} difference(s):\n- ${differences.join('\n- ')}`);
    process.exitCode = 1;
  }
} catch (error) {
  const { message, cause } = error as Error;
  console.error(cause ? `No server answers at port ${API_PORT}. Is it running?` : message);
  process.exitCode = 1;
}
