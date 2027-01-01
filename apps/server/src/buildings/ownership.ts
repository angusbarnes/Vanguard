import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import { remember } from '../world/memory';
import { findPlayerAccountId, openBankAccount } from '../assets/accounts';
import { closeBankAccounts } from '../bank/accounts';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { interruptResearch } from '../research/service';
import { hasIncome, payIncome } from './income';
import { settleBuildings } from './jobs';
import { writeDownProduction } from './production';
import { reassignBuilders } from './projects';
import { closeSurroundings } from './surroundings';
import { loadBuildings, toPublicBuilding, type BuildingRecord } from './records';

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
  const [settled] = await loadBuildings(tx, { id: building.id });
  if (!settled) throw new Error(`Building ${building.id} is gone`);
  const { worldId, ownerPlayerId } = settled;

  await writeDownProduction(ctx, tx, settled, now, 'Produced before changing hands');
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
  await closeSurroundings(ctx, tx, building, now);
  // The standing orders of the old owner do not pass to the new one.
  const update = async () => {
    await remember(
      tx,
      buildings,
      tx
        .update(buildings)
        .set({
          ownerPlayerId: toPlayerId,
          defensive: false,
          autoCollect: false,
          autoSupply: false,
          continuousRecipeId: null,
        })
        .where(eq(buildings.id, id))
        .returning(),
    );
  };
  if (ctx.definitions.buildings.get(building.buildingType)?.research) {
    // Both players' projects keep the progress made with the universities they had.
    const from = { worldId, playerId: fromPlayerId };
    const to = { worldId, playerId: toPlayerId };
    await interruptResearch(ctx, tx, from, now, () => interruptResearch(ctx, tx, to, now, update));
  } else {
    await update();
  }

  if (ctx.definitions.buildings.get(building.buildingType)?.bank) {
    await closeBankAccounts(ctx, tx, building, 'sold', now);
    await openBankAccount(tx, worldId, toPlayerId, id);
  }

  const [changed] = await loadBuildings(tx, { id });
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
