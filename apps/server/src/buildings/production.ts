import { eq } from 'drizzle-orm';
import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import { cropsOf, transferEntries } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { remember } from '../world/memory';
import { AppError } from '../api/errors';
import { getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import {
  loadBuildings,
  loadBuildingStates,
  loadOwnedBuildings,
  productionAt,
  type BuildingRecord,
} from './records';

/**
 * Writes down what a building has produced by itself up to now (spec 8.5), for
 * when its production is about to change. The building must be locked and
 * settled. Returns its production state; null if it produces nothing.
 */
export async function writeDownProduction(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  /** Game time, ms. */
  now: number,
  description: string,
) {
  const { id, worldId, inventoryAccountId } = building;
  const state = (await loadBuildingStates(ctx, tx, worldId, [building])).get(id);
  const production = state ? productionAt(ctx.definitions, building, state, now) : null;
  if (!production) return null;
  const entries = transferEntries(
    await getSystemAccountId(tx, worldId, 'production'),
    inventoryAccountId,
    production.made,
  );
  if (entries.length > 0) {
    await postTransaction(tx, {
      worldId,
      type: 'PRODUCTION',
      actorPlayerId: null,
      reference: { type: 'building', id },
      description,
      gameTime: now,
      entries,
    });
  }
  await remember(
    tx,
    buildings,
    tx
      .update(buildings)
      .set({ lastProductionAt: new Date(production.lastProductionAt) })
      .where(eq(buildings.id, id))
      .returning(),
  );
  return production;
}

/** Chooses what a farm grows from now on (spec 8.7). What it has grown stays in its store. */
export async function setCrop(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  cropId: string,
): Promise<OwnedBuilding> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
    const definition = building && ctx.definitions.buildings.get(building.buildingType);
    if (!definition) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (!cropsOf(definition).includes(cropId)) {
      throw new AppError(409, 'CROP_NOT_AVAILABLE', `This cannot be grown here.`);
    }
    await writeDownProduction(ctx, tx, building, now, 'Grown before a change of crops');
    await remember(
      tx,
      buildings,
      tx.update(buildings).set({ cropId }).where(eq(buildings.id, buildingId)).returning(),
    );
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    const [changed] = await loadOwnedBuildings(ctx, tx, world.id, { id: buildingId }, now);
    if (!changed) throw new Error(`Building ${buildingId} is gone`);
    return changed;
  });
}
