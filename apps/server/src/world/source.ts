import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTiledMap, type DefinitionRegistry, type WorldMap } from '@vanguard/game-engine';

/** Repository `maps/` directory, where Tiled source maps live (maps/<key>/<key>.tmj). */
export const DEFAULT_MAPS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../maps',
);

export function worldMapPath(key: string, mapsDir = DEFAULT_MAPS_DIR): string {
  return resolve(mapsDir, key, `${key}.tmj`);
}

/**
 * Reads a Tiled .tmj file (and any external tilesets it references, resolved
 * relative to the map file) and converts it into a validated WorldMap.
 */
export function loadTiledWorldMap(path: string, registry: DefinitionRegistry): WorldMap {
  const json: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const baseDir = dirname(path);
  return parseTiledMap(
    json,
    (source) => JSON.parse(readFileSync(resolve(baseDir, source), 'utf8')) as unknown,
    registry,
  );
}
