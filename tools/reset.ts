/**
 * Starts the game over: deletes EVERYTHING in the development database
 * (accounts, sessions, world, buildings, ledger), then recreates it with the
 * administrator account and the world.
 *
 *   pnpm reset                  same map
 *   pnpm reset --new-map        a new map from a random seed
 *   pnpm reset --seed <n|text>  a new map from this seed
 *   ... --yes                   do not ask for confirmation
 *
 * A new map replaces maps/<key>/<key>.tmj, including any edits made in Tiled.
 * Only works on a database on this machine.
 */
import { randomInt } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { createDatabase, runMigrations, seizeLock } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { seedDatabase } from '../apps/server/src/bootstrap/seed-database';
import { loadConfig } from '../apps/server/src/config';
import { worldLockName } from '../apps/server/src/world/lock';
import { loadTiledWorldMap } from '../apps/server/src/world/source';
import { mapFilePath, mapFileSize, parseSeed, writeGeneratedMap } from './map-file';

const { values } = parseArgs({
  options: {
    'new-map': { type: 'boolean', default: false },
    seed: { type: 'string' },
    yes: { type: 'boolean', short: 'y', default: false },
  },
});

const config = loadConfig();
const target = new URL(config.DATABASE_URL);
const key = config.WORLD_KEY;
const newMap = values['new-map'] || values.seed !== undefined;

async function confirmed(): Promise<boolean> {
  console.log(`This deletes all accounts and progress in ${target.host}${target.pathname}`);
  if (newMap) console.log(`and replaces the map file ${mapFilePath(key)}.`);
  if (values.yes) return true;
  if (!process.stdin.isTTY) {
    console.error('Nobody to ask for confirmation. Add --yes to go ahead.');
    return false;
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await prompt.question('Continue? [y/N] ')).trim());
  } finally {
    prompt.close();
  }
}

async function reset(): Promise<void> {
  // Everything that can go wrong with the map happens before anything is deleted.
  const definitions = loadDefaultDefinitions();
  if (newMap) {
    const seed = values.seed ? parseSeed(values.seed) : randomInt(2 ** 32);
    const size = mapFileSize(key) ?? { width: 128, height: 128 };
    writeGeneratedMap(definitions, { key, ...size, seed });
    console.log(`Generated a ${size.width}x${size.height} map from seed ${seed}.`);
  }
  loadTiledWorldMap(mapFilePath(key), definitions);

  // A running server stops changing anything until it has its lock back. Then it reads the new
  // world into its memory.
  const lock = await seizeLock(config.DATABASE_URL, worldLockName(key));
  const { db, close } = createDatabase(config.DATABASE_URL, { maxConnections: 1 });
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`drop schema if exists drizzle cascade`);
      await tx.execute(sql`drop schema if exists public cascade`);
      await tx.execute(sql`create schema public`);
    });
    await runMigrations(config.DATABASE_URL);
    await seedDatabase(db, definitions, config);
  } finally {
    await close();
    await lock.release();
  }
  console.log('Done. Reload the game in your browser and log in again.');
}

const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
if (config.NODE_ENV === 'production' || !isLocal) {
  console.error(`Refusing to reset ${target.host}: this is for local development only.`);
  process.exitCode = 1;
} else if (await confirmed()) {
  await reset();
} else {
  console.log('Nothing was changed.');
  process.exitCode = 1;
}
