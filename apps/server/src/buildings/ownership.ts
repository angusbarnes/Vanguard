import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import { transferEntries } from '@vanguard/game-engine';
import { findPlayerAccountId, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { interruptResearch } from '../research/service';
import { hasIncome, payIncome } from './income';
import { settleBuildings } from './jobs';
import { reassignBuilders } from './projects';
import {
  loadBuildings,
  loadBuildingStates,
  productionAt,
  toPublicBuilding,
  type BuildingRecord,
} from './records';

/**
 * Gives a building another owner (spec 10.4). The ledger moves the building's
 * asset; this does everything else. What it has done so far is counted for the
 * old owner, what it does from now on for the new one.
 */

/**
 * Writes down everything the building has done up to now, under its old
 * owner's research. Call before the ownership changes; the row must be locked.
 */
export async function closeAccounts(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  /** Game time, ms. */
  now: number,
): Promise<BuildingRecord> {
  await settleBuildings(ctx, tx, [building], now);
  const [settled] = await loadBuildings(tx, eq(buildings.id, building.id));
  if (!settled) throw new Error(`Building ${building.id} is gone`);
  const { worldId, ownerPlayerId } = settled;

  const state = (await loadBuildingStates(ctx, tx, worldId, [settled])).get(settled.id);
  const production = state ? productionAt(ctx.definitions, settled, state, now) : null;
  if (production && production.produced > 0) {
    await postTransaction(tx, {
      worldId,
      type: 'PRODUCTION',
      actorPlayerId: null,
      reference: { type: 'building', id: settled.id },
      description: 'Produced before changing hands',
      gameTime: now,
      entries: transferEntries(
        await getSystemAccountId(tx, worldId, 'production'),
        settled.inventoryAccountId,
        { [production.profile.assetId]: production.produced },
      ),
    });
  }
  if (production) {
    await tx
      .update(buildings)
      .set({ lastProductionAt: new Date(production.lastProductionAt) })
      .where(eq(buildings.id, settled.id));
  }
  if (hasIncome(ctx, settled)) {
    const playerAccountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
    if (!playerAccountId) throw new Error(`Player ${ownerPlayerId} has no account`);
    await payIncome(ctx, tx, {
      worldId,
      playerId: ownerPlayerId,
      playerAccountId,
      buildings: [settled],
      now,
    });
  }
  return settled;
}

/** Changes the owner of a building that `closeAccounts` has dealt with. */
export async function changeOwner(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  toPlayerId: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const { id, worldId, ownerPlayerId: fromPlayerId } = building;
  // The standing orders of the old owner do not pass to the new one.
  const update = async () => {
    await tx
      .update(buildings)
      .set({ ownerPlayerId: toPlayerId, defensive: false, continuousRecipeId: null })
      .where(eq(buildings.id, id));
  };
  if (ctx.definitions.buildings.get(building.buildingType)?.research) {
    // Both players' projects keep the progress made with the universities they had.
    const from = { worldId, playerId: fromPlayerId };
    const to = { worldId, playerId: toPlayerId };
    await interruptResearch(ctx, tx, from, now, () => interruptResearch(ctx, tx, to, now, update));
  } else {
    await update();
  }

  const [changed] = await loadBuildings(tx, eq(buildings.id, id));
  if (changed) {
    const view = toPublicBuilding(changed, now);
    await publishToWorld(tx, worldId, 'world.building.changed', view);
  }
  for (const playerId of [fromPlayerId, toPlayerId]) {
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: id });
    // Houses, and so builders, may have changed hands.
    await reassignBuilders(ctx, tx, { worldId, playerId }, now);
  }
}
