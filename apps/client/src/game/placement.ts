import {
  productionProfile,
  unmetRequirement,
  validatePlacement,
  workableDeposits,
} from '@vanguard/game-engine';
import type {
  BuildingDefinition,
  DepositRef,
  OwnedBuilding,
  PositionedDeposit,
  PublicBuilding,
  ResearchResponse,
} from '@vanguard/shared';
import type { TileCoordinate } from './bridge';
import { buildingDefinition, definitions } from './definitions';
import type { WorldMapData } from './map/WorldMapData';

/** Where a player could build. For display: the server checks every order again. */

export interface PlacementSituation {
  world: WorldMapData;
  worldBuildings: readonly PublicBuilding[];
  ownBuildings: readonly OwnedBuilding[];
  playerId: string;
}

export const depositKey = (d: DepositRef) => `${d.x},${d.y},${d.resourceId}`;
const tileKey = (t: TileCoordinate) => `${t.x},${t.y}`;

/** Why a building cannot be ordered at all, wherever it would stand; null if it can. */
export function refusalOf(
  definition: BuildingDefinition,
  game: {
    worldBuildings: readonly PublicBuilding[];
    ownBuildings: readonly OwnedBuilding[];
    research: ResearchResponse | null;
  },
): string | null {
  const unmet = unmetRequirement(definitions, definition, {
    research: new Set(game.research?.completed.map((c) => c.researchId)),
    buildings: game.ownBuildings.map((b) => ({
      type: b.buildingType,
      finished: b.status === 'active',
      population: b.population,
    })),
    inWorld: game.worldBuildings.filter((b) => b.buildingType === definition.id).length,
  });
  return unmet?.message ?? null;
}

/** Checks the placement rules for one building, tile after tile. */
export function placementChecker(
  definition: BuildingDefinition,
  { world, worldBuildings, ownBuildings, playerId }: PlacementSituation,
) {
  // Rival lumbermills are not known to be using a deposit; the server will say so.
  const inUse = new Set(ownBuildings.flatMap((b) => (b.deposit ? [depositKey(b.deposit)] : [])));
  const occupied = new Set(worldBuildings.map(tileKey));
  const rivalCapitals = worldBuildings.flatMap((b) => {
    const effects = buildingDefinition(b.buildingType)?.effects;
    return effects && b.ownerId !== playerId && b.status === 'active'
      ? [{ x: b.x, y: b.y, protectionRadius: effects.protectionRadius }]
      : [];
  });
  const rule = definition.placement.deposit;
  return (tile: TileCoordinate) => {
    const nearby = rule
      ? world
          .depositsNear(tile.x, tile.y, rule.range)
          .map((d) => ({ ...d, inUse: inUse.has(depositKey(d)) }))
      : [];
    /** The free ones that it could work, best first. */
    const deposits = bestFirst(definition, workableDeposits(definition, tile, nearby)).filter(
      (d) => !d.inUse,
    );
    const result = validatePlacement(
      {
        definition,
        tile: { ...tile, terrainId: world.terrainAt(tile.x, tile.y) ?? '' },
        tileOccupied: occupied.has(tileKey(tile)),
        chosenDeposit: deposits[0] ?? null,
        deposits: nearby,
        rivalCapitals,
      },
      definitions,
    );
    return { refusal: result.ok ? null : result.message, deposits };
  };
}

/** One entry per tile, row by row: 1 where the building can stand. */
export function allowedTiles(
  definition: BuildingDefinition,
  situation: PlacementSituation,
): Uint8Array {
  const { width, height } = situation.world;
  const check = placementChecker(definition, situation);
  const allowed = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (check({ x, y }).refusal === null) allowed[y * width + x] = 1;
    }
  }
  return allowed;
}

const rateAt = (definition: BuildingDefinition, deposit: PositionedDeposit) =>
  productionProfile(definitions, definition, { deposit })?.ratePerHour ?? 0;

const bestFirst = <T extends PositionedDeposit>(definition: BuildingDefinition, deposits: T[]) =>
  [...deposits].sort((a, b) => rateAt(definition, b) - rateAt(definition, a));

/** Buildings by what they are for, derived from their abilities, for the build menu. */
export const BUILD_CATEGORIES = [
  { id: 'gather', label: 'Gather' },
  { id: 'make', label: 'Make' },
  { id: 'people', label: 'People' },
  { id: 'trade', label: 'Store & trade' },
  { id: 'military', label: 'Military' },
] as const;
export type BuildCategory = (typeof BUILD_CATEGORIES)[number]['id'];

export function categoryOf(d: BuildingDefinition): BuildCategory {
  if (d.effects) return 'people';
  if (d.production) return 'gather';
  if (d.storage || d.trading || d.market || d.toll || d.exhibits) return 'trade';
  if (d.auras?.some((a) => a.stat === 'convoy_speed')) return 'trade';
  if (d.housing || d.housesBuilders || d.research) return 'people';
  if (d.garrison || d.guns || d.recovers || d.reveals || d.cover !== undefined) return 'military';
  if (d.auras?.some((a) => a.stat === 'production')) return 'gather';
  return 'make';
}
