import { eq } from 'drizzle-orm';
import { worlds, type Database } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import { importWorldMap } from './import';
import { loadTiledWorldMap, worldMapPath } from './source';

/** "alpha-world" -> "Alpha World" */
export function displayNameFromKey(key: string): string {
  return key
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Imports the world `key` from maps/<key>/<key>.tmj.
 * Returns null when the world already exists and `replace` is false.
 */
export async function importWorldFromFile(
  db: Database,
  registry: DefinitionRegistry,
  options: {
    key: string;
    file?: string;
    name?: string;
    replace?: boolean;
    onlyIfMissing?: boolean;
    initialGameSpeed?: number;
  },
) {
  if (options.onlyIfMissing) {
    const [existing] = await db
      .select({ id: worlds.id })
      .from(worlds)
      .where(eq(worlds.key, options.key));
    if (existing) return null;
  }
  const file = options.file ?? worldMapPath(options.key);
  const map = loadTiledWorldMap(file, registry);
  return importWorldMap(db, registry, {
    key: options.key,
    name: options.name ?? displayNameFromKey(options.key),
    map,
    configuration: { sourceFile: file.replace(/\\/g, '/').split('/maps/').pop() },
    replace: options.replace ?? false,
    ...(options.initialGameSpeed && { initialGameSpeed: options.initialGameSpeed }),
  });
}
