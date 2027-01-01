import { parseArgs } from 'node:util';
import { createDatabase } from '@vanguard/db';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { loadConfig } from '../config';
import { importWorldFromFile } from '../world/bootstrap';
import { withoutServer } from '../world/lock';

/**
 * Imports a Tiled map into the database.
 *
 *   pnpm world:import [--key alpha-world] [--file path/to/map.tmj] [--name "Alpha World"] [--replace]
 *
 * --replace deletes the existing world with that key first (development only).
 */
const config = loadConfig();
const { values } = parseArgs({
  options: {
    key: { type: 'string', default: config.WORLD_KEY },
    file: { type: 'string' },
    name: { type: 'string' },
    replace: { type: 'boolean', default: false },
  },
});

const { db, close } = createDatabase(config.DATABASE_URL, { maxConnections: 1 });
try {
  await withoutServer(config, async () => {
    const result = await importWorldFromFile(db, loadDefaultDefinitions(), {
      key: values.key,
      ...(values.file && { file: values.file }),
      ...(values.name && { name: values.name }),
      replace: values.replace,
      initialGameSpeed: config.INITIAL_GAME_SPEED,
    });
    console.log(
      `Imported world "${values.key}": ${result?.tiles} tiles, ${result?.deposits} deposits.`,
    );
  });
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await close();
}
