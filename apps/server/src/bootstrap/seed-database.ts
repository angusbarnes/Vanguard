import { sql } from 'drizzle-orm';
import { players, type Database } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import { syncAssetDefinitions } from '../assets/definitions';
import { registerPlayer } from '../authentication/accounts';
import type { ServerConfig } from '../config';
import { importWorldFromFile } from '../world/bootstrap';

/**
 * Creates the first administrator account and imports the configured world
 * (maps/<WORLD_KEY>/<WORLD_KEY>.tmj) if they do not exist. Safe to run
 * repeatedly. Uses the same account service as registration, so seeded data
 * follows the normal rules.
 */
export async function seedDatabase(
  db: Database,
  definitions: DefinitionRegistry,
  config: ServerConfig,
): Promise<void> {
  await syncAssetDefinitions(db, definitions);

  const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'admin123';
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

  const imported = await importWorldFromFile(db, definitions, {
    key: config.WORLD_KEY,
    onlyIfMissing: true,
    initialGameSpeed: config.INITIAL_GAME_SPEED,
  });
  console.log(
    imported
      ? `Imported world "${config.WORLD_KEY}" (${imported.tiles} tiles, ${imported.deposits} deposits).`
      : `World "${config.WORLD_KEY}" already exists; nothing to do.`,
  );
}
