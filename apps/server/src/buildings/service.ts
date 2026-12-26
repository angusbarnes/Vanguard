import { and, between, eq } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import type {
  BuildingDetailResponse,
  BuildingInventoryResponse,
  BuildingListResponse,
  PublicBuilding,
  TileBounds,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getBalances, getBalancesByAccount } from '../assets/accounts';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { listFreeConstructions } from './construction';
import { loadBuildings, productionAt, toOwnedBuilding, toPublicBuilding } from './records';

/**
 * Building queries (spec 20.3). Looking at a building calculates its current
 * production but never writes it; only collecting does.
 */

/** Every standing building in an area, as any player may see it. */
export async function listPublicBuildings(
  ctx: GameContext,
  worldId: string,
  bounds: TileBounds,
): Promise<PublicBuilding[]> {
  const now = await getGameTime(ctx, ctx.db, worldId);
  const records = await loadBuildings(
    ctx.db,
    and(
      eq(buildings.worldId, worldId),
      between(buildings.tileX, bounds.x, bounds.x + bounds.width - 1),
      between(buildings.tileY, bounds.y, bounds.y + bounds.height - 1),
    ),
  );
  return records.map((b) => toPublicBuilding(b, now));
}

export async function listOwnedBuildings(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<BuildingListResponse> {
  const [now, records, freeConstructions] = await Promise.all([
    getGameTime(ctx, ctx.db, world.id),
    loadBuildings(
      ctx.db,
      and(eq(buildings.worldId, world.id), eq(buildings.ownerPlayerId, playerId)),
    ),
    listFreeConstructions(ctx, world.id, playerId),
  ]);
  const inventories = await getBalancesByAccount(
    ctx.db,
    records.map((b) => b.inventoryAccountId),
  );
  return {
    buildings: records.map((b) =>
      toOwnedBuilding(ctx.definitions, b, inventories.get(b.inventoryAccountId) ?? {}, now),
    ),
    freeConstructions,
  };
}

export async function getBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingDetailResponse> {
  const { building, now } = await findBuilding(ctx, world, buildingId);
  if (building.ownerPlayerId !== playerId) {
    return { owned: false, building: toPublicBuilding(building, now) };
  }
  const inventory = await getBalances(ctx.db, building.inventoryAccountId);
  return { owned: true, building: toOwnedBuilding(ctx.definitions, building, inventory, now) };
}

/** What could be collected right now. Owner only. */
export async function getBuildingInventory(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingInventoryResponse> {
  const { building, now } = await findBuilding(ctx, world, buildingId);
  if (building.ownerPlayerId !== playerId) throw buildingNotFound();
  const balances = await getBalances(ctx.db, building.inventoryAccountId);
  const production = productionAt(ctx.definitions, building, balances, now);
  if (production) {
    balances[production.profile.assetId] = production.stored + production.produced;
  }
  return { accountId: building.inventoryAccountId, balances };
}

async function findBuilding(ctx: GameContext, world: WorldRow, buildingId: string) {
  const [building] = await loadBuildings(
    ctx.db,
    and(eq(buildings.id, buildingId), eq(buildings.worldId, world.id)),
  );
  if (!building) throw buildingNotFound();
  return { building, now: await getGameTime(ctx, ctx.db, world.id) };
}

const buildingNotFound = () =>
  new AppError(404, 'BUILDING_NOT_FOUND', 'There is no such building.');
