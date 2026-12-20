/**
 * Generates a world map and writes it as a Tiled map that references
 * maps/<key>/terrain.tsj (create that first with `pnpm assets:placeholder`).
 *
 *   pnpm map:generate [--key alpha-world] [--width 64] [--height 64] [--seed <n|text>]
 *
 * The output can be opened and hand-edited in Tiled, then imported with
 * `pnpm world:import`. Generation is deterministic: the default seed is derived
 * from the map key, so re-running reproduces the same map.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  generateWorldMap,
  loadDefaultDefinitions,
  seedFromString,
  toTiledMap,
} from '@vanguard/game-engine';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    key: { type: 'string', default: 'alpha-world' },
    width: { type: 'string', default: '64' },
    height: { type: 'string', default: '64' },
    seed: { type: 'string' },
  },
});

const key = values.key;
const width = Number(values.width);
const height = Number(values.height);
const seedText = values.seed ?? key;
const seed = /^\d+$/.test(seedText) ? Number(seedText) : seedFromString(seedText);

const tilesetPath = resolve(ROOT, 'maps', key, 'terrain.tsj');
const tileset = JSON.parse(readFileSync(tilesetPath, 'utf8')) as {
  tilewidth: number;
  tileheight: number;
  tiles: { id: number; properties?: { name: string; value: unknown }[] }[];
};
const terrainTileIds: Record<string, number> = {};
for (const tile of tileset.tiles) {
  const terrain = tile.properties?.find((p) => p.name === 'terrain')?.value;
  if (typeof terrain === 'string') terrainTileIds[terrain] = tile.id;
}

const registry = loadDefaultDefinitions();
const map = generateWorldMap({ width, height, seed }, registry);
const tiled = toTiledMap(map, {
  tileWidth: tileset.tilewidth,
  tileHeight: tileset.tileheight,
  tilesetSource: 'terrain.tsj',
  terrainTileIds,
  properties: { generator: 'vanguard', seed },
});

const out = resolve(ROOT, 'maps', key, `${key}.tmj`);
writeFileSync(out, `${JSON.stringify(tiled)}\n`);
console.log(`Wrote ${out} (${width}x${height}, seed ${seed}, ${map.deposits.length} deposits).`);
