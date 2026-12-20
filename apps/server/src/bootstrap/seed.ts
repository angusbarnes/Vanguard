import { sql } from 'drizzle-orm';
import { createDatabase, players } from '@vanguard/db';
import { registerPlayer } from '../authentication/accounts';
import { loadConfig } from '../config';

/**
 * Development seed: creates the first administrator account if it does not
 * exist. Safe to run repeatedly. Uses the same account service as
 * registration, so seeded data follows the normal rules.
 */
const config = loadConfig();
const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
const password = process.env.SEED_ADMIN_PASSWORD ?? 'admin123';

const { db, close } = createDatabase(config.DATABASE_URL, { maxConnections: 1 });
try {
  const [existing] = await db
    .select({ id: players.id })
    .from(players)
    .where(sql`lower(${players.username}) = ${username.toLowerCase()}`);

  if (existing) {
    console.log(`Admin "${username}" already exists; nothing to do.`);
  } else {
    await registerPlayer(db, { username, password, role: 'admin' }, config.PASSWORD_SCHEME);
    console.log(`Created admin "${username}".`);
  }
} finally {
  await close();
}
