/**
 * Generates a world map and writes it as a Tiled map that references
 * maps/<key>/terrain.tsj (create that first with `pnpm assets:placeholder`).
 *
 *   pnpm map:generate [--key alpha-world] [--width 128] [--height 128] [--seed <n|text>]
 *
 * The output can be opened and hand-edited in Tiled, then imported with
 * `pnpm world:import`. Generation is deterministic: the default seed is derived
 * from the map key, so re-running reproduces the same map.
 */
import { parseArgs } from 'node:util';
import { loadDefaultDefinitions } from '@vanguard/game-engine';
import { parseSeed, writeGeneratedMap } from './map-file';

const { values } = parseArgs({
  options: {
    key: { type: 'string', default: 'alpha-world' },
    width: { type: 'string', default: '128' },
    height: { type: 'string', default: '128' },
    seed: { type: 'string' },
  },
});

const width = Number(values.width);
const height = Number(values.height);
const seed = parseSeed(values.seed ?? values.key);
const { file, deposits } = writeGeneratedMap(loadDefaultDefinitions(), {
  key: values.key,
  width,
  height,
  seed,
});
console.log(`Wrote ${file} (${width}x${height}, seed ${seed}, ${deposits} deposits).`);
