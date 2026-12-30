import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { generateWorldMap } from './generation';
import { isInBounds, terrainAt, validateWorldMap, type WorldMap } from './map';
import { createRandom, seedFromString } from './random';
import { parseTiledMap, TiledImportError, toTiledMap } from './tiled';

const registry = loadDefaultDefinitions();
const terrainTileIds = { grassland: 0, forest: 1, hills: 2, mountains: 3, water: 4, desert: 5 };
const tileset = {
  name: 'terrain',
  tiles: Object.entries(terrainTileIds).map(([terrain, id]) => ({
    id,
    properties: [{ name: 'terrain', type: 'string', value: terrain }],
  })),
};
const resolve = (source: string) => {
  if (source === 'terrain.tsj') return tileset;
  throw new Error('not found');
};
const exportOptions = {
  tileWidth: 32,
  tileHeight: 32,
  tilesetSource: 'terrain.tsj',
  terrainTileIds,
};

describe('random', () => {
  it('is deterministic per seed', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(createRandom(43)()).not.toBe(createRandom(42)());
  });

  it('hashes strings to stable seeds', () => {
    expect(seedFromString('alpha-world')).toBe(seedFromString('alpha-world'));
    expect(seedFromString('alpha-world')).not.toBe(seedFromString('beta-world'));
  });
});

describe('map helpers', () => {
  it('checks bounds', () => {
    const map = { width: 4, height: 3 };
    expect(isInBounds(map, 0, 0)).toBe(true);
    expect(isInBounds(map, 3, 2)).toBe(true);
    expect(isInBounds(map, 4, 0)).toBe(false);
    expect(isInBounds(map, -1, 0)).toBe(false);
    expect(isInBounds(map, 1.5, 0)).toBe(false);
  });

  it('rejects deposits on terrain that cannot hold them', () => {
    const map: WorldMap = {
      width: 2,
      height: 1,
      terrain: ['grassland', 'forest'],
      deposits: [
        { x: 0, y: 0, resourceId: 'iron', abundanceGradeId: 'rich' },
        { x: 1, y: 0, resourceId: 'wood', abundanceGradeId: 'rich' },
        { x: 1, y: 0, resourceId: 'wood', abundanceGradeId: 'poor' },
      ],
    };
    const issues = validateWorldMap(map, registry);
    expect(issues).toHaveLength(2);
    expect(issues[0]).toMatch(/on grassland, which cannot hold iron/);
    expect(issues[1]).toMatch(/duplicated/);
  });
});

describe('world generation', () => {
  const map = generateWorldMap({ width: 64, height: 64, seed: 1234 }, registry);

  it('is deterministic', () => {
    expect(generateWorldMap({ width: 64, height: 64, seed: 1234 }, registry)).toEqual(map);
    expect(generateWorldMap({ width: 64, height: 64, seed: 99 }, registry)).not.toEqual(map);
  });

  it('produces every terrain type in roughly the configured shares', () => {
    const counts = new Map<string, number>();
    for (const t of map.terrain) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const terrain of registry.terrain.keys()) expect(counts.get(terrain)).toBeGreaterThan(0);
    expect((counts.get('water') ?? 0) / map.terrain.length).toBeCloseTo(0.14, 2);
  });

  it('places only valid deposits, including every resource', () => {
    expect(validateWorldMap(map, registry)).toEqual([]);
    const resources = new Set(map.deposits.map((d) => d.resourceId));
    expect([...resources].sort()).toEqual(['copper', 'crude_oil', 'gold', 'iron', 'wood']);
  });

  it('keeps the map edge mostly water', () => {
    let water = 0;
    for (let x = 0; x < 64; x++) if (terrainAt(map, x, 0) === 'water') water++;
    expect(water).toBeGreaterThan(32);
  });
});

describe('Tiled import/export', () => {
  const map = generateWorldMap({ width: 24, height: 16, seed: 7 }, registry);

  it('round-trips a generated map', () => {
    const tiled = toTiledMap(map, exportOptions);
    expect(parseTiledMap(tiled, resolve, registry)).toEqual(map);
  });

  it('survives a JSON round-trip (as written to disk)', () => {
    const tiled = JSON.parse(JSON.stringify(toTiledMap(map, exportOptions)));
    expect(parseTiledMap(tiled, resolve, registry)).toEqual(map);
  });

  it('ignores tile flip flags in gids', () => {
    const tiled = toTiledMap(map, exportOptions) as { layers: { data?: number[] }[] };
    const data = tiled.layers[0]?.data ?? [];
    data[0] = ((data[0] ?? 0) | 0x80000000) >>> 0; // horizontally flipped
    expect(parseTiledMap(tiled, resolve, registry).terrain[0]).toBe(map.terrain[0]);
  });

  it('supports embedded tilesets', () => {
    const tiled = toTiledMap(map, exportOptions) as { tilesets: unknown[] };
    tiled.tilesets = [{ firstgid: 1, ...tileset }];
    expect(parseTiledMap(tiled, resolve, registry).terrain).toEqual(map.terrain);
  });

  it('reports missing terrain properties, empty tiles and base64 layers', () => {
    const tiled = toTiledMap(map, exportOptions) as { layers: { data?: number[] }[] };
    const data = tiled.layers[0]?.data ?? [];
    data[0] = 0;
    data[1] = 99;
    try {
      parseTiledMap(tiled, resolve, registry);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(TiledImportError);
      const issues = (error as TiledImportError).issues;
      expect(issues).toContainEqual(expect.stringMatching(/tile \(0, 0\) is empty/));
      expect(issues).toContainEqual(expect.stringMatching(/gid 99, which has no "terrain"/));
    }

    const encoded = toTiledMap(map, exportOptions) as { layers: Record<string, unknown>[] };
    encoded.layers[0] = { ...encoded.layers[0], data: 'eJzt...', encoding: 'base64' };
    expect(() => parseTiledMap(encoded, resolve, registry)).toThrow(/CSV/);
  });

  it('reads deposits from rectangle and tile objects by their centre', () => {
    const tiled = toTiledMap(
      { width: 3, height: 3, terrain: Array(9).fill('forest'), deposits: [] },
      exportOptions,
    ) as { layers: { objects?: unknown[] }[] };
    const props = [
      { name: 'resource', type: 'string', value: 'wood' },
      { name: 'abundance', type: 'string', value: 'rich' },
    ];
    tiled.layers[1]!.objects = [
      { id: 1, x: 64, y: 32, width: 32, height: 32, properties: props }, // rect -> (2,1)
      { id: 2, x: 0, y: 96, width: 32, height: 32, gid: 2, properties: props }, // tile obj -> (0,2)
    ];
    const parsed = parseTiledMap(tiled, resolve, registry);
    expect(parsed.deposits.map((d) => [d.x, d.y])).toEqual([
      [2, 1],
      [0, 2],
    ]);
  });

  it('rejects a missing external tileset', () => {
    const tiled = toTiledMap(map, { ...exportOptions, tilesetSource: 'missing.tsj' });
    expect(() => parseTiledMap(tiled, resolve, registry)).toThrow(/cannot load tileset/);
  });
});
