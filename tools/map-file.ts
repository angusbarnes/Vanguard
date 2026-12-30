import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorldMap, seedFromString, toTiledMap } from '@vanguard/game-engine';
import type { DefinitionRegistry } from '@vanguard/game-engine';

/** Generated worlds as Tiled files, shared by the map and reset commands. */

const MAPS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'maps');
export const mapFilePath = (key: string) => resolve(MAPS_DIR, key, `${key}.tmj`);

/** A seed given as text: digits are used as they are, anything else is hashed. */
export const parseSeed = (text: string) =>
  /^\d+$/.test(text) ? Number(text) : seedFromString(text);

/** Size of the existing map file, so that regenerating it can keep it. */
export function mapFileSize(key: string): { width: number; height: number } | null {
  const file = mapFilePath(key);
  if (!existsSync(file)) return null;
  const { width, height } = JSON.parse(readFileSync(file, 'utf8')) as {
    width: number;
    height: number;
  };
  return { width, height };
}

/** Generates a world and writes it to maps/<key>/<key>.tmj, replacing what is there. */
export function writeGeneratedMap(
  registry: DefinitionRegistry,
  options: { key: string; width: number; height: number; seed: number },
): { file: string; deposits: number } {
  const { key, width, height, seed } = options;
  const tileset = JSON.parse(readFileSync(resolve(MAPS_DIR, key, 'terrain.tsj'), 'utf8')) as {
    tilewidth: number;
    tileheight: number;
    tiles: { id: number; properties?: { name: string; value: unknown }[] }[];
  };
  const terrainTileIds: Record<string, number> = {};
  for (const tile of tileset.tiles) {
    const terrain = tile.properties?.find((p) => p.name === 'terrain')?.value;
    if (typeof terrain === 'string') terrainTileIds[terrain] = tile.id;
  }

  const map = generateWorldMap({ width, height, seed }, registry);
  const tiled = toTiledMap(map, {
    tileWidth: tileset.tilewidth,
    tileHeight: tileset.tileheight,
    tilesetSource: 'terrain.tsj',
    terrainTileIds,
    properties: { generator: 'vanguard', seed },
  });
  const file = mapFilePath(key);
  writeFileSync(file, `${JSON.stringify(tiled)}\n`);
  return { file, deposits: map.deposits.length };
}
