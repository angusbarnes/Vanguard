import { and, asc, eq, ne, type SQL } from 'drizzle-orm';
import {
  buildings,
  players,
  playerSettings,
  tileResourceDeposits,
  worldTiles,
  type BuildingRow,
  type DbExecutor,
} from '@vanguard/db';
import {
  accrueProduction,
  productionProfile,
  type DefinitionRegistry,
  type ProductionProfile,
} from '@vanguard/game-engine';
import type {
  AssetBalances,
  BuildingStatus,
  DepositRef,
  OwnedBuilding,
  PublicBuilding,
} from '@vanguard/shared';

/** A building row together with its owner's name and the deposit it works. */
export interface BuildingRecord extends BuildingRow {
  ownerName: string;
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

export interface StorageState {
  profile: ProductionProfile;
  /** Already in the building's account. */
  stored: number;
  /** Produced since, not yet written to the ledger. */
  produced: number;
  lastProductionAt: number;
}

/** Production of a building up to `now`; null if it does not produce or is unfinished. */
export function productionAt(
  registry: DefinitionRegistry,
  b: BuildingRecord,
  inventory: AssetBalances,
  now: number,
): StorageState | null {
  const definition = registry.buildings.get(b.buildingType);
  const profile = definition && productionProfile(registry, definition, b.deposit);
  if (!profile || statusAt(b, now) !== 'active') return null;
  const stored = inventory[profile.assetId] ?? 0;
  const accrual = accrueProduction({
    ratePerHour: profile.ratePerHour,
    capacity: profile.capacity,
    stored,
    lastProductionAt: (b.lastProductionAt ?? b.constructionCompletesAt).getTime(),
    now,
  });
  return { profile, stored, ...accrual };
}

export function toPublicBuilding(b: BuildingRecord, now: number): PublicBuilding {
  return {
    id: b.id,
    buildingType: b.buildingType,
    ownerId: b.ownerPlayerId,
    ownerName: b.ownerName,
    x: b.tileX,
    y: b.tileY,
    status: statusAt(b, now),
    constructionStartedAt: b.constructionStartedAt.toISOString(),
    constructionCompletesAt: b.constructionCompletesAt.toISOString(),
  };
}

export function toOwnedBuilding(
  registry: DefinitionRegistry,
  b: BuildingRecord,
  inventory: AssetBalances,
  now: number,
): OwnedBuilding {
  const definition = registry.buildings.get(b.buildingType);
  const profile = definition && productionProfile(registry, definition, b.deposit);
  const state = productionAt(registry, b, inventory, now);
  const started =
    b.lastProductionAt ?? (statusAt(b, now) === 'active' ? b.constructionCompletesAt : null);
  return {
    ...toPublicBuilding(b, now),
    inventoryAccountId: b.inventoryAccountId,
    deposit: b.deposit,
    production: profile
      ? {
          ...profile,
          stored: inventory[profile.assetId] ?? 0,
          lastProductionAt: started?.toISOString() ?? null,
          available: state ? state.stored + state.produced : 0,
        }
      : null,
  };
}
