import { describe, expect, it, vi } from 'vitest';
import { CHUNK_SIZE, type WorldSummary, type WorldTilesResponse } from '@vanguard/shared';
import { WorldMapData, type ChunkPosition } from './WorldMapData';

const SIZE = CHUNK_SIZE * 12 + 5;
const summary = { width: SIZE, height: SIZE } as WorldSummary;
const overview = { step: 1, width: 1, height: 1, terrainPalette: ['hills'], terrain: '0' };

const chunkAt = ({ x, y }: ChunkPosition): WorldTilesResponse => {
  const bounds = {
    x: x * CHUNK_SIZE,
    y: y * CHUNK_SIZE,
    width: Math.min(CHUNK_SIZE, SIZE - x * CHUNK_SIZE),
    height: Math.min(CHUNK_SIZE, SIZE - y * CHUNK_SIZE),
  };
  return {
    bounds,
    terrainPalette: ['hills'],
    terrain: new Array<number>(bounds.width * bounds.height).fill(0),
    deposits: [{ x: bounds.x, y: bounds.y, resourceId: 'iron', abundanceGradeId: 'rich' }],
  };
};
const setup = () => {
  const load = vi.fn(async (at: readonly ChunkPosition[]) => ({ chunks: at.map(chunkAt) }));
  return { load, world: new WorldMapData(summary, overview, load) };
};
const arrived = () => new Promise((resolve) => setTimeout(resolve));

describe('the map in chunks', () => {
  it('knows a tile once its chunk has arrived', async () => {
    const { world } = setup();
    expect(world.terrainAt(1, 1)).toBeUndefined();
    world.look({ x: 0, y: 0, width: 10, height: 10 });
    expect(world.isKnown(1, 1)).toBe(false);
    await arrived();
    expect(world.terrainAt(1, 1)).toBe('hills');
    expect(world.depositsAt(0, 0)).toHaveLength(1);
    expect(world.terrainAt(-1, 0)).toBeUndefined();
  });

  it('asks for each chunk once, and only for those in the area', async () => {
    const { world, load } = setup();
    const area = { x: CHUNK_SIZE - 1, y: 0, width: 2, height: 1 };
    world.look(area);
    world.look(area);
    await arrived();
    world.look(area);
    expect(load.mock.calls.flatMap(([at]) => at)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('does not call the surroundings known while a neighbouring chunk is missing', async () => {
    const { world } = setup();
    world.look({ x: 0, y: 0, width: 1, height: 1 });
    await arrived();
    expect(world.isKnown(0, 0, 3)).toBe(true); // Beyond the edge there is nothing to know.
    expect(world.isKnown(CHUNK_SIZE - 1, 0, 3)).toBe(false);
  });

  it('drops what nobody looks at, but not what is pinned', async () => {
    const { world } = setup();
    world.pin(0, 0, 0);
    world.look({ x: 0, y: 0, width: SIZE, height: SIZE });
    await arrived();
    world.look({ x: SIZE - 1, y: SIZE - 1, width: 1, height: 1 });
    expect(world.terrainAt(0, 0)).toBe('hills');
    expect(world.terrainAt(SIZE - 1, SIZE - 1)).toBe('hills');
    expect([...world.loadedChunks()].length).toBeLessThan(13 * 13);
  });

  it('copes with the smaller chunks at the edge', async () => {
    const { world } = setup();
    world.look({ x: SIZE - 2, y: SIZE - 2, width: 50, height: 50 });
    await arrived();
    expect(world.terrainAt(SIZE - 1, SIZE - 1)).toBe('hills');
    expect(world.terrainAt(SIZE, SIZE)).toBeUndefined();
  });
});
