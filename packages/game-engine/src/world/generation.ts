import type { DefinitionRegistry } from '../definitions/registry';
import { assertValidWorldMap, type ResourceDeposit, type WorldMap } from './map';
import { createFractalNoise, createRandom, weightedPick } from './random';

/**
 * Procedural world generation.
 *
 * Used to produce the initial Alpha World map (exported to Tiled format so it
 * can be hand-edited) and maps for tests. Fully deterministic: the same seed
 * and settings always produce the same map.
 *
 * Algorithm:
 * 1. Two fractal value-noise fields: elevation and moisture.
 * 2. Elevation is lowered towards the map edges so the world reads as a
 *    continent with coasts rather than an arbitrary crop.
 * 3. Terrain is assigned by *quantiles* rather than fixed thresholds, so each
 *    terrain covers a predictable share of the map whatever the seed:
 *    lowest elevation -> water, highest -> mountains, next -> hills; remaining
 *    land by moisture -> forest (wettest), desert (driest), grassland.
 * 4. Each tile rolls for a deposit of every resource its terrain allows, with
 *    per-terrain chances and weighted abundance grades.
 *
 * All numbers live in GenerationSettings so balance can be tuned as data.
 */
export interface GenerationSettings {
  width: number;
  height: number;
  seed: number;
  /** Share of all tiles per elevation band. */
  waterShare: number;
  mountainShare: number;
  hillShare: number;
  /** Share of remaining (non-water/hill/mountain) land per moisture band. */
  forestShare: number;
  desertShare: number;
  /** Terrain ids used for each band (data, so new terrain can be mapped in). */
  bands: {
    water: string;
    mountains: string;
    hills: string;
    forest: string;
    desert: string;
    plains: string;
  };
  /** depositChance[terrainId][resourceId] = probability a tile gets that deposit. */
  depositChance: Record<string, Record<string, number>>;
  /** Abundance grade weights, optionally overridden per terrain. */
  gradeWeights: Record<string, number>;
  gradeWeightsByTerrain: Record<string, Record<string, number>>;
}

export const DEFAULT_GENERATION_SETTINGS: Omit<GenerationSettings, 'width' | 'height' | 'seed'> = {
  waterShare: 0.14,
  mountainShare: 0.06,
  hillShare: 0.12,
  forestShare: 0.32,
  desertShare: 0.14,
  bands: {
    water: 'water',
    mountains: 'mountains',
    hills: 'hills',
    forest: 'forest',
    desert: 'desert',
    plains: 'grassland',
  },
  depositChance: {
    forest: { wood: 0.3 },
    hills: { iron: 0.12, copper: 0.09, gold: 0.025 },
    mountains: { iron: 0.25, copper: 0.16, gold: 0.06 },
    desert: { gold: 0.03 },
    water: { crude_oil: 0.3 },
  },
  gradeWeights: { poor: 35, moderate: 40, rich: 20, exceptional: 5 },
  gradeWeightsByTerrain: {
    mountains: { poor: 20, moderate: 40, rich: 28, exceptional: 12 },
  },
};

export function generateWorldMap(
  options: Partial<GenerationSettings> & Pick<GenerationSettings, 'width' | 'height' | 'seed'>,
  registry: DefinitionRegistry,
): WorldMap {
  const s: GenerationSettings = { ...DEFAULT_GENERATION_SETTINGS, ...options };
  const { width, height } = s;
  const count = width * height;

  const elevationNoise = createFractalNoise(s.seed, {
    octaves: 4,
    baseFrequency: 1 / 16,
    persistence: 0.5,
  });
  const moistureNoise = createFractalNoise(s.seed ^ 0x5bd1e995, {
    octaves: 3,
    baseFrequency: 1 / 20,
    persistence: 0.5,
  });

  const elevation = new Float64Array(count);
  const moisture = new Float64Array(count);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // Distance from centre, normalised so the edge midpoints are 1.
      const dx = (x + 0.5) / width - 0.5;
      const dy = (y + 0.5) / height - 0.5;
      const edge = Math.max(0, Math.hypot(dx, dy) * 2 - 0.7);
      elevation[i] = elevationNoise(x, y) - edge * 0.6;
      moisture[i] = moistureNoise(x, y);
    }
  }

  const terrain = new Array<string>(count);
  const byElevation = rankIndices(elevation);
  const waterCount = Math.round(count * s.waterShare);
  const mountainCount = Math.round(count * s.mountainShare);
  const hillCount = Math.round(count * s.hillShare);
  const land: number[] = [];
  byElevation.forEach((tile, rank) => {
    if (rank < waterCount) terrain[tile] = s.bands.water;
    else if (rank >= count - mountainCount) terrain[tile] = s.bands.mountains;
    else if (rank >= count - mountainCount - hillCount) terrain[tile] = s.bands.hills;
    else land.push(tile);
  });

  const landByMoisture = [...land].sort((a, b) => (moisture[a] ?? 0) - (moisture[b] ?? 0) || a - b);
  const desertCount = Math.round(land.length * s.desertShare);
  const forestCount = Math.round(land.length * s.forestShare);
  landByMoisture.forEach((tile, rank) => {
    if (rank < desertCount) terrain[tile] = s.bands.desert;
    else if (rank >= land.length - forestCount) terrain[tile] = s.bands.forest;
    else terrain[tile] = s.bands.plains;
  });

  const random = createRandom(s.seed ^ 0x2545f491);
  const deposits: ResourceDeposit[] = [];
  for (let i = 0; i < count; i++) {
    const terrainId = terrain[i] ?? '';
    const chances = s.depositChance[terrainId];
    if (!chances) continue;
    const allowed = registry.terrain.get(terrainId)?.naturalResources ?? [];
    for (const resourceId of allowed) {
      const chance = chances[resourceId] ?? 0;
      if (random() < chance) {
        const weights = s.gradeWeightsByTerrain[terrainId] ?? s.gradeWeights;
        deposits.push({
          x: i % width,
          y: Math.floor(i / width),
          resourceId,
          abundanceGradeId: weightedPick(weights, random()),
        });
      }
    }
  }

  const map: WorldMap = { width, height, terrain, deposits };
  assertValidWorldMap(map, registry);
  return map;
}

/** Tile indices sorted by ascending value (ties broken by index for determinism). */
function rankIndices(values: Float64Array): number[] {
  return Array.from(values.keys()).sort((a, b) => (values[a] ?? 0) - (values[b] ?? 0) || a - b);
}
