import { and, between, eq, inArray } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import { splitContents } from '@vanguard/game-engine';
import type {
  BuildingDetailResponse,
  BuildingInventoryResponse,
  BuildingListResponse,
  PublicBuilding,
  TileBounds,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { listFreeConstructions } from './construction';
import {
  loadBuildings,
  loadBuildingStates,
  loadOwnedBuildings,
  toOwnedBuilding,
  toPublicBuilding,
  type BuildingRecord,
} from './records';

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
  /** Only these, if given. Those that are gone or belong to somebody else are left out. */
  ids?: readonly string[],
): Promise<BuildingListResponse> {
  const now = await getGameTime(ctx, ctx.db, world.id);
  const [owned, freeConstructions] = await Promise.all([
    loadOwnedBuildings(
      ctx,
      ctx.db,
      world.id,
      and(eq(buildings.ownerPlayerId, playerId), ids && inArray(buildings.id, [...ids])),
      now,
    ),
    listFreeConstructions(ctx, world.id, playerId),
  ]);
  return { buildings: owned, freeConstructions };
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
  return { owned: true, building: await ownedView(ctx, building, now) };
}

/** What could be collected right now, which excludes units. Owner only. */
export async function getBuildingInventory(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingInventoryResponse> {
  const { building, now } = await findBuilding(ctx, world, buildingId);
  if (building.ownerPlayerId !== playerId) throw buildingNotFound();
  const { contents } = await ownedView(ctx, building, now);
  return {
    accountId: building.inventoryAccountId,
    balances: splitContents(ctx.definitions, contents).goods,
  };
}

async function ownedView(ctx: GameContext, building: BuildingRecord, now: number) {
  const states = await loadBuildingStates(ctx, ctx.db, building.worldId, [building]);
  const state = states.get(building.id);
  if (!state) throw new Error(`No state loaded for building ${building.id}`);
  return toOwnedBuilding(ctx.definitions, building, state, now);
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
