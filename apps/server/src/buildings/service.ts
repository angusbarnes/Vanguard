import { type WorldRow } from '@vanguard/db';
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
import { observerOf } from '../visibility/knowledge';
import { readWorld } from '../world/queue';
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
  ownerPlayerId?: string,
): Promise<PublicBuilding[]> {
  return readWorld(ctx, async () => {
    const now = await getGameTime(ctx, ctx.db, worldId);
    const inside = (b: BuildingRecord) =>
      b.tileX >= bounds.x &&
      b.tileX < bounds.x + bounds.width &&
      b.tileY >= bounds.y &&
      b.tileY < bounds.y + bounds.height;
    const standing = await loadBuildings(ctx.db, { worldId, ownerPlayerId });
    return standing.filter(inside).map((b) => toPublicBuilding(b, now));
  });
}

export async function listOwnedBuildings(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  /** Only these, if given. Those that are gone or belong to somebody else are left out. */
  ids?: readonly string[],
): Promise<BuildingListResponse> {
  return readWorld(ctx, async () => {
    const now = await getGameTime(ctx, ctx.db, world.id);
    return {
      buildings: await loadOwnedBuildings(
        ctx,
        ctx.db,
        world.id,
        { ownerPlayerId: playerId, ids },
        now,
      ),
      freeConstructions: await listFreeConstructions(ctx, world.id, playerId),
    };
  });
}

export async function getBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingDetailResponse> {
  return readWorld(ctx, async () => {
    const { building, now } = await findBuilding(ctx, world, buildingId);
    if ((await knowledge(ctx, building, playerId, now)) !== 'everything') {
      return { owned: false, building: toPublicBuilding(building, now) };
    }
    return { owned: true, building: await ownedView(ctx, building, now) };
  });
}

const knowledge = async (
  ctx: GameContext,
  building: BuildingRecord,
  playerId: string,
  now: number,
) => {
  const { worldId } = building;
  const observer = await observerOf(ctx.definitions, ctx.db, { worldId, playerId, now });
  return observer.building(building);
};

/** What could be collected right now, which excludes units. Owner only. */
export async function getBuildingInventory(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingInventoryResponse> {
  return readWorld(ctx, async () => {
    const { building, now } = await findBuilding(ctx, world, buildingId);
    if ((await knowledge(ctx, building, playerId, now)) !== 'everything') throw buildingNotFound();
    const { contents } = await ownedView(ctx, building, now);
    return {
      accountId: building.inventoryAccountId,
      balances: splitContents(ctx.definitions, contents).goods,
    };
  });
}

async function ownedView(ctx: GameContext, building: BuildingRecord, now: number) {
  const states = await loadBuildingStates(ctx, ctx.db, building.worldId, [building]);
  const state = states.get(building.id);
  if (!state) throw new Error(`No state loaded for building ${building.id}`);
  return toOwnedBuilding(ctx.definitions, building, state, now);
}

async function findBuilding(ctx: GameContext, world: WorldRow, buildingId: string) {
  const [building] = await loadBuildings(ctx.db, { id: buildingId, worldId: world.id });
  if (!building) throw buildingNotFound();
  return { building, now: await getGameTime(ctx, ctx.db, world.id) };
}

const buildingNotFound = () =>
  new AppError(404, 'BUILDING_NOT_FOUND', 'There is no such building.');
