import { buildings, type Transaction } from '@vanguard/db';
import { changeRow } from '../world/memory';
import { findPlayerAccountId, openBankAccount } from '../assets/accounts';
import { closeBankAccounts } from '../bank/accounts';
import type { GameContext } from '../context';
import { forgetStore } from '../logistics/links';
import { publishChange, publishToPlayer } from '../realtime/publish';
import { interruptResearch } from '../research/service';
import { paysIncome, payIncome } from './income';
import { settleBuildings } from './jobs';
import { writeDownProduction } from './production';
import { reassignBuilders } from './projects';
import { closeSurroundings } from './surroundings';
import { loadBuildings, type BuildingRecord } from './records';
import { endTradeOrders } from '../trade/orders';
import { buildingName } from './construction';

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
  if (paysIncome(ctx, settled)) {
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
    changeRow(tx, buildings, id, {
      ownerPlayerId: toPlayerId,
      defensive: false,
      autoCollect: false,
      autoSupply: false,
      itemLimits: {},
      deliverToId: null,
      drawFromId: null,
      continuousRecipeId: null,
    });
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

  await forgetStore(ctx, tx, building, 'belongs to somebody else now');
  const sold = `The ${buildingName(ctx, building).toLowerCase()} belongs to somebody else now.`;
  await endTradeOrders(ctx, tx, building, sold, now);

  publishChange(tx, 'building', { ...building, ownerPlayerId: toPlayerId });
  for (const playerId of [fromPlayerId, toPlayerId]) {
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: id });
    // Houses, and so builders, may have changed hands.
    await reassignBuilders(ctx, tx, { worldId, playerId }, now);
  }
}
