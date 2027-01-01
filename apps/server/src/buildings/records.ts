import { and, asc, eq, inArray, ne, type SQL } from 'drizzle-orm';
import {
  buildings,
  players,
  playerSettings,
  productionJobs,
  tileResourceDeposits,
  worldTiles,
  type BuildingRow,
  type DbExecutor,
  type ProductionJobRow,
} from '@vanguard/db';
import {
  activeBoosts,
  boostsFor,
  producedResource,
  produce,
  productionProfile,
  workedUntil,
  type AuraSite,
  type Boost,
  type CompletedResearch,
  type DefinitionRegistry,
  type ProductionState,
} from '@vanguard/game-engine';
import {
  auraStatSchema,
  type AssetBalances,
  type BuildingStatus,
  type DepositRef,
  type OwnedBuilding,
  type PublicBuilding,
} from '@vanguard/shared';
import { getBalancesByAccount } from '../assets/accounts';
import type { GameContext } from '../context';
import { loadFreeSpace } from '../logistics/space';
import { knownCompletions, loadResearch } from '../research/service';

/** A building row together with its owner's name and colour, and the deposit it works. */
export interface BuildingRecord extends BuildingRow {
  ownerName: string;
  ownerColour: number;
  deposit: (DepositRef & { abundanceGradeId: string }) | null;
}

/**
 * Loads standing (not destroyed) buildings, ordered by id. With `lock`, the
 * building rows are locked for update; the fixed order prevents deadlocks
 * between commands that touch several buildings.
 */
export async function loadBuildings(
  db: DbExecutor,
  where: SQL | undefined,
  options: { lock?: boolean } = {},
): Promise<BuildingRecord[]> {
  const query = db
    .select({
      building: buildings,
      username: players.username,
      displayName: playerSettings.displayName,
      ownerColour: players.colour,
      depositX: worldTiles.x,
      depositY: worldTiles.y,
      resourceId: tileResourceDeposits.resourceId,
      abundanceGradeId: tileResourceDeposits.abundanceGradeId,
    })
    .from(buildings)
    .innerJoin(players, eq(players.id, buildings.ownerPlayerId))
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .leftJoin(tileResourceDeposits, eq(tileResourceDeposits.id, buildings.depositId))
    .leftJoin(worldTiles, eq(worldTiles.id, tileResourceDeposits.tileId))
    .where(and(ne(buildings.status, 'destroyed'), where))
    .orderBy(asc(buildings.id));
  const rows = await (options.lock ? query.for('update', { of: buildings }) : query);

  return rows.map((r) => ({
    ...r.building,
    ownerName: r.displayName ?? r.username,
    ownerColour: r.ownerColour,
    deposit:
      r.resourceId !== null &&
      r.abundanceGradeId !== null &&
      r.depositX !== null &&
      r.depositY !== null
        ? {
            x: r.depositX,
            y: r.depositY,
            resourceId: r.resourceId,
            abundanceGradeId: r.abundanceGradeId,
          }
        : null,
  }));
}

/**
 * Status at a moment in game time. Construction that is due counts as finished
 * even if the worker has not processed the completion event yet.
 */
export function statusAt(b: BuildingRow, now: number): BuildingStatus {
  return b.status === 'under_construction' && b.constructionCompletesAt.getTime() <= now
    ? 'active'
    : b.status;
}

/** The oldest first, by when they were finished. */
export const byAge = (a: BuildingRow, b: BuildingRow): number =>
  a.constructionCompletesAt.getTime() - b.constructionCompletesAt.getTime() ||
  a.id.localeCompare(b.id);

/** What only the owner may know about a building, as stored. */
export interface BuildingState {
  inventory: AssetBalances;
  job: ProductionJobRow | null;
  /** Research of the owner, including the predicted completion of the current project. */
  research: readonly CompletedResearch[];
  /** How much more a warehouse or museum can take; null for other buildings. */
  freeSpace: number | null;
  /** What other buildings of the owner do for it, and when (spec 7.6). */
  boosts: readonly Boost[];
}

/** A building as far as auras are concerned. */
export const siteOf = (b: BuildingRow): AuraSite => ({
  id: b.id,
  type: b.buildingType,
  x: b.tileX,
  y: b.tileY,
  activeFrom: b.constructionCompletesAt.getTime(),
  damagedAt: b.damagedAt?.getTime() ?? null,
  supplied: suppliedTime(b),
});

export const suppliedTime = ({ suppliedFrom, suppliedUntil }: BuildingRow) =>
  suppliedFrom && suppliedUntil
    ? { from: suppliedFrom.getTime(), until: suppliedUntil.getTime() }
    : null;

/** What other buildings do for each of these, by building id. */
export async function loadBoosts(
  registry: DefinitionRegistry,
  db: DbExecutor,
  worldId: string,
  records: readonly BuildingRow[],
): Promise<Map<string, Boost[]>> {
  const types = [...registry.buildings.values()].filter((d) => d.auras).map((d) => d.id);
  const owners = [...new Set(records.map((b) => b.ownerPlayerId))];
  if (types.length === 0 || owners.length === 0) return new Map();
  const sources = await db
    .select()
    .from(buildings)
    .where(
      and(
        eq(buildings.worldId, worldId),
        ne(buildings.status, 'destroyed'),
        inArray(buildings.buildingType, types),
        inArray(buildings.ownerPlayerId, owners),
      ),
    );
  return new Map(
    records.map((b) => {
      const own = sources.filter((s) => s.ownerPlayerId === b.ownerPlayerId);
      return [b.id, boostsFor(registry, siteOf(b), own.map(siteOf))];
    }),
  );
}

/** Until when a building has done its work: damage stops most of them. */
export const workedAt = (registry: DefinitionRegistry, b: BuildingRow, now: number): number =>
  workedUntil(registry.buildings.get(b.buildingType), b.damagedAt?.getTime() ?? null, now);

/** Whether a job is finished. In a damaged building it waits. */
export const isJobDue = (
  registry: DefinitionRegistry,
  b: BuildingRow,
  job: ProductionJobRow,
  now: number,
) => job.completesAt.getTime() <= workedAt(registry, b, now);

/**
 * Jobs in progress, by building id. Deliberately not a join in
 * `loadBuildings`: a locking query that had to wait still returns joined rows
 * as they were before the wait. A separate query afterwards sees the present.
 */
export async function loadCurrentJobs(
  db: DbExecutor,
  buildingIds: readonly string[],
): Promise<Map<string, ProductionJobRow>> {
  if (buildingIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(productionJobs)
    .where(
      and(
        inArray(productionJobs.buildingId, [...buildingIds]),
        eq(productionJobs.status, 'in_progress'),
      ),
    );
  return new Map(rows.map((job) => [job.buildingId, job]));
}

/** All jobs in progress in a world, by building id. See `getBuildingBalances` for why. */
export async function loadJobsInWorld(
  db: DbExecutor,
  worldId: string,
): Promise<Map<string, ProductionJobRow>> {
  const rows = await db
    .select({ job: productionJobs })
    .from(productionJobs)
    .innerJoin(buildings, eq(buildings.id, productionJobs.buildingId))
    .where(and(eq(buildings.worldId, worldId), eq(productionJobs.status, 'in_progress')));
  return new Map(rows.map(({ job }) => [job.buildingId, job]));
}

/** Private state of buildings in one world, by building id. */
export async function loadBuildingStates(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  records: readonly BuildingRecord[],
): Promise<Map<string, BuildingState>> {
  const inventories = await getBalancesByAccount(
    db,
    records.map((b) => b.inventoryAccountId),
  );
  const jobs = await loadCurrentJobs(
    db,
    records.map((b) => b.id),
  );
  const research = await loadResearch(ctx.definitions, db, worldId, [
    ...new Set(records.map((b) => b.ownerPlayerId)),
  ]);
  const space = await loadFreeSpace(ctx.definitions, db, records);
  const boosts = await loadBoosts(ctx.definitions, db, worldId, records);
  return new Map(
    records.map((b) => [
      b.id,
      {
        freeSpace: space.get(b.id) ?? null,
        boosts: boosts.get(b.id) ?? [],
        inventory: inventories.get(b.inventoryAccountId) ?? {},
        job: jobs.get(b.id) ?? null,
        research: knownCompletions(research.get(b.ownerPlayerId)),
      },
    ]),
  );
}

const productionSite = (b: BuildingRecord) => ({ deposit: b.deposit, crop: b.cropId });

/** Production of a building up to `now`; null if it does not produce or is unfinished. */
export function productionAt(
  registry: DefinitionRegistry,
  b: BuildingRecord,
  { inventory, research, boosts }: BuildingState,
  now: number,
): ProductionState | null {
  const definition = registry.buildings.get(b.buildingType);
  if (!definition || statusAt(b, now) !== 'active') return null;
  const site = productionSite(b);
  const output = producedResource(definition, site);
  return produce(
    registry,
    definition,
    site,
    research,
    {
      stored: output ? (inventory[output] ?? 0) : 0,
      builtAt: b.constructionCompletesAt.getTime(),
      lastProductionAt: (b.lastProductionAt ?? b.constructionCompletesAt).getTime(),
      now: workedAt(registry, b, now),
    },
    boosts,
  );
}

export function toPublicBuilding(b: BuildingRecord, now: number): PublicBuilding {
  return {
    id: b.id,
    buildingType: b.buildingType,
    ownerId: b.ownerPlayerId,
    ownerName: b.ownerName,
    ownerColour: b.ownerColour,
    x: b.tileX,
    y: b.tileY,
    status: statusAt(b, now),
    name: b.name,
    constructionStartedAt: b.constructionStartedAt.toISOString(),
    constructionCompletesAt: b.constructionCompletesAt.toISOString(),
    health: b.health,
    damagedAt: b.damagedAt?.toISOString() ?? null,
    repairStartedAt: b.repairStartedAt?.toISOString() ?? null,
    repairCompletesAt: b.repairCompletesAt?.toISOString() ?? null,
  };
}

/** A building as its owner sees it: everything due by `now` counts as done. */
export function toOwnedBuilding(
  registry: DefinitionRegistry,
  b: BuildingRecord,
  state: BuildingState,
  now: number,
): OwnedBuilding {
  const definition = registry.buildings.get(b.buildingType);
  const produced = productionAt(registry, b, state, now);
  // An unfinished building already shows the rate it will have.
  const profile =
    produced?.profile ?? (definition && productionProfile(registry, definition, productionSite(b)));

  const contents: AssetBalances = { ...state.inventory };
  const add = (id: string, n: number) => {
    if (n > 0) contents[id] = (contents[id] ?? 0) + n;
  };
  if (produced) Object.entries(produced.made).forEach(([id, n]) => add(id, n));
  const { job } = state;
  const jobDue = job !== null && isJobDue(registry, b, job, now);
  if (jobDue) Object.entries(job.outputs).forEach(([id, n]) => add(id, n));

  return {
    ...toPublicBuilding(b, now),
    inventoryAccountId: b.inventoryAccountId,
    deposit: b.deposit,
    production: profile
      ? {
          ...profile,
          stored: contents[profile.assetId] ?? 0,
          lastProductionAt: produced ? new Date(produced.lastProductionAt).toISOString() : null,
        }
      : null,
    contents,
    job:
      job && !jobDue
        ? {
            id: job.id,
            recipeId: job.recipeId,
            quantity: job.quantity,
            outputs: job.outputs,
            startedAt: job.startedAt.toISOString(),
            completesAt: job.completesAt.toISOString(),
          }
        : null,
    continuousRecipeId: b.continuousRecipeId,
    defensive: b.defensive,
    autoCollect: b.autoCollect,
    autoSupply: b.autoSupply,
    freeSpace: state.freeSpace,
    boosts: auraStatSchema.options
      .flatMap((stat) => activeBoosts(state.boosts, stat, now))
      .map(({ stat, percent, sourceId, sourceType }) => ({ stat, percent, sourceId, sourceType })),
    supplied:
      b.suppliedFrom && b.suppliedUntil
        ? { from: b.suppliedFrom.toISOString(), until: b.suppliedUntil.toISOString() }
        : null,
    population: b.population,
  };
}

/** Loads buildings the way their owner sees them. */
export async function loadOwnedBuildings(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  where: SQL | undefined,
  now: number,
): Promise<OwnedBuilding[]> {
  const records = await loadBuildings(db, and(eq(buildings.worldId, worldId), where));
  const states = await loadBuildingStates(ctx, db, worldId, records);
  return records.flatMap((b) => {
    const state = states.get(b.id);
    return state ? [toOwnedBuilding(ctx.definitions, b, state, now)] : [];
  });
}
