/**
 * Searches for ways over land in a thread of its own (spec 12.8). Plain
 * JavaScript, so that it starts the same under tsx, Vitest and Node. The search
 * itself is the engine's, whose types Node strips as it loads the file.
 */
import { parentPort } from 'node:worker_threads';
import { searchTiles } from '../../../../packages/game-engine/src/world/tile-search.ts';

const grids = new Map();

parentPort.on('message', ({ id, key, grid, from, to }) => {
  if (grid) grids.set(key, grid);
  parentPort.postMessage({ id, route: searchTiles(grids.get(key), from, to) });
});
