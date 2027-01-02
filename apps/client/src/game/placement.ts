import {
  constructionCost,
  landInReach,
  productionProfile,
  unmetRequirement,
  validatePlacement,
  workableDeposits,
} from '@vanguard/game-engine';
import type {
  AssetAmounts,
  BuildingDefinition,
  ClaimsResponse,
  DepositRef,
  OwnedBuilding,
  PositionedDeposit,
  PublicBuilding,
  ResearchResponse,
} from '@vanguard/shared';
import type { TileCoordinate } from './bridge';
import { definitions } from './definitions';
import type { Land } from './map/land';
import type { Chunk, WorldMapData } from './map/WorldMapData';

/** Where a player could build. For display: the server checks every order again. */

export interface PlacementSituation {
  world: WorldMapData;
  worldBuildings: readonly PublicBuilding[];
  land: Land;
  ownBuildings: readonly OwnedBuilding[];
  playerId: string;
}

export const depositKey = (d: DepositRef) => `${d.x},${d.y},${d.resourceId}`;
const tileKey = (t: TileCoordinate) => `${t.x},${t.y}`;

/** Why a building cannot be ordered at all, wherever it would stand; null if it can. */
export function refusalOf(
  definition: BuildingDefinition,
  game: {
    claims: ClaimsResponse;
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
    inWorld: game.claims.standing[definition.id] ?? 0,
  });
  return unmet?.message ?? null;
}

/** What the next one of a type costs the player, with those that they have counted. */
export const nextCost = (
  definition: BuildingDefinition,
  ownBuildings: readonly OwnedBuilding[],
): AssetAmounts =>
  constructionCost(definition, ownBuildings.filter((b) => b.buildingType === definition.id).length);

/** Checks the placement rules for one building, tile after tile. */
export function placementChecker(
  definition: BuildingDefinition,
  { world, worldBuildings, land, ownBuildings, playerId }: PlacementSituation,
) {
  // Rival lumbermills are not known to be using a deposit; the server will say so.
  const inUse = new Set(ownBuildings.flatMap((b) => (b.deposit ? [depositKey(b.deposit)] : [])));
  const occupied = new Set(worldBuildings.map(tileKey));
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
    const landOwner = land.ownerAt(tile);
    const result = validatePlacement(
      {
        definition,
        tile: { ...tile, terrainId: world.terrainAt(tile.x, tile.y) ?? '' },
        tileOccupied: occupied.has(tileKey(tile)),
        chosenDeposit: deposits[0] ?? null,
        deposits: nearby,
        isForeignLand: landOwner !== null && landOwner.id !== playerId,
      },
      definitions,
    );
    return { refusal: result.ok ? null : result.message, deposits };
  };
}

/**
 * Where a building could stand, worked out chunk by chunk as the map gets
 * known. Make a new one whenever the situation changes.
 */
export class PlacementSurvey {
  private readonly check: ReturnType<typeof placementChecker>;
  private readonly range: number;
  private readonly world: WorldMapData;
  private readonly situation: PlacementSituation;
  private readonly territory: BuildingDefinition['territory'];
  private readonly surveyed = new Map<Chunk, Uint8Array>();

  constructor(definition: BuildingDefinition, situation: PlacementSituation) {
    this.check = placementChecker(definition, situation);
    this.range = definition.placement.deposit?.range ?? 0;
    this.world = situation.world;
    this.situation = situation;
    this.territory = definition.territory;
  }

  /**
   * One entry per tile of the chunk, row by row: 1 where the building can stand.
   * Null as long as a neighbour that may hold a deposit in reach is missing.
   */
  chunk(chunk: Chunk): Uint8Array | null {
    const done = this.surveyed.get(chunk);
    if (done) return done;
    const { x, y, width, height } = chunk.bounds;
    const corners = [x, x + width - 1].flatMap((cx) =>
      [y, y + height - 1].map((cy) => [cx, cy] as const),
    );
    if (!corners.every(([cx, cy]) => this.world.isKnown(cx, cy, this.range))) return null;
    const allowed = new Uint8Array(width * height);
    for (let i = 0; i < allowed.length; i++) {
      const tile = { x: x + (i % width), y: y + Math.floor(i / width) };
      if (this.check(tile).refusal === null) allowed[i] = 1;
    }
    this.surveyed.set(chunk, allowed);
    return allowed;
  }

  allows(tile: TileCoordinate): boolean {
    return this.world.isKnown(tile.x, tile.y, this.range) && this.check(tile).refusal === null;
  }

  /**
   * The land that its owner would win with it there. Null if it would hold none:
   * it never does, or it would not be connected.
   */
  newLand(tile: TileCoordinate): TileCoordinate[] | null {
    const { world, land, playerId } = this.situation;
    if (!this.territory) return null;
    if (!this.territory.independent && land.ownerAt(tile)?.id !== playerId) return null;
    const costAt = (x: number, y: number) =>
      definitions.terrain.get(world.terrainAt(x, y) ?? '')?.landCost ?? 1;
    const { width, height } = world;
    const patch = landInReach({ width, height, costAt }, tile, this.territory.reach);
    const won: TileCoordinate[] = [];
    patch.covers.forEach((covered, i) => {
      const at = { x: patch.x + (i % patch.width), y: patch.y + Math.floor(i / patch.width) };
      if (covered && !land.ownerAt(at)) won.push(at);
    });
    return won;
  }

  /** Whether there is a place for it in the part of the map that is known. */
  hasPlace(): boolean {
    return [...this.world.loadedChunks()].some((c) => this.chunk(c)?.includes(1));
  }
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
  if (d.storage || d.trading || d.market || d.bank || d.toll || d.exhibits) return 'trade';
  if (d.auras?.some((a) => a.stat === 'convoy_speed')) return 'trade';
  if (d.housing || d.housesBuilders || d.research) return 'people';
  if (d.garrison || d.guns || d.recovers || d.reveals || d.cover !== undefined) return 'military';
  if (d.auras?.some((a) => a.stat === 'production')) return 'gather';
  return 'make';
}
