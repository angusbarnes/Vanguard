import { and, eq, inArray } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import { assetName, isWithinRadius, transferEntries } from '@vanguard/game-engine';
import type { TransferUnitsRequest, TransferUnitsResponse } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { postTransaction } from '../assets/ledger';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import { settleBuildings } from './jobs';
import { loadBuildings, loadOwnedBuildings, statusAt } from './records';

/**
 * Moves finished units from where they were made to a garrison nearby
 * (spec 12.2). Instant and free, but only over a short distance and never
 * from one garrison to another: that is what armies are for.
 */
export async function transferUnits(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  fromBuildingId: string,
  { toBuildingId, units }: TransferUnitsRequest,
): Promise<TransferUnitsResponse> {
  for (const id of Object.keys(units)) {
    if (!ctx.definitions.units.has(id)) {
      throw new AppError(400, 'UNKNOWN_UNIT', `"${id}" is not a unit.`);
    }
  }
  return ctx.db.transaction(async (tx) => {
    const both = inArray(buildings.id, [fromBuildingId, toBuildingId]);
    const locked = await loadBuildings(tx, and(both, eq(buildings.ownerPlayerId, playerId)), {
      lock: true,
    });
    const from = locked.find((b) => b.id === fromBuildingId);
    const to = locked.find((b) => b.id === toBuildingId);
    if (!from || !to) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');

    const now = await getGameTime(ctx, tx, world.id);
    if (locked.some((b) => statusAt(b, now) !== 'active')) {
      throw new AppError(409, 'BUILDING_NOT_READY', 'Both buildings must be finished.');
    }
    const isGarrison = (type: string) => ctx.definitions.buildings.get(type)?.garrison === true;
    if (isGarrison(from.buildingType)) {
      throw new AppError(
        409,
        'UNITS_GARRISONED',
        'Units in a garrison can only leave it as part of an army.',
      );
    }
    if (!isGarrison(to.buildingType)) {
      throw new AppError(409, 'NOT_A_GARRISON', 'Units can only be stationed in a garrison.');
    }
    const range = ctx.definitions.config.unitTransferRange;
    if (!isWithinRadius({ x: from.tileX, y: from.tileY }, { x: to.tileX, y: to.tileY }, range)) {
      throw new AppError(409, 'OUT_OF_RANGE', `The garrison must be within ${range} tiles.`);
    }

    await settleBuildings(ctx, tx, locked, now);
    const moved = Object.entries(units)
      .map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`)
      .join(', ');
    await postTransaction(tx, {
      worldId: world.id,
      type: 'UNIT_TRANSFER',
      actorPlayerId: playerId,
      reference: { type: 'building', id: to.id },
      description: `Moved ${moved} from ${buildingName(ctx, from)} at (${from.tileX}, ${from.tileY}) to ${buildingName(ctx, to)} at (${to.tileX}, ${to.tileY})`,
      gameTime: now,
      entries: transferEntries(from.inventoryAccountId, to.inventoryAccountId, units),
    });
    for (const b of locked) {
      await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: b.id });
    }
    return { buildings: await loadOwnedBuildings(ctx, tx, world.id, both, now) };
  });
}
