import { eq } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import type { OwnedBuilding } from '@vanguard/shared';
import { remember } from '../world/memory';
import { AppError } from '../api/errors';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import { loadBuildings, loadOwnedBuildings } from './records';

/**
 * Switches the defensive setting of a building (spec 16.4). While it is on, the
 * units inside come out against every enemy who comes close. That is up to the
 * simulation, which looks at the setting right after this.
 */
export async function setDefensive(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  defensive: boolean,
): Promise<OwnedBuilding> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const mine = { id: buildingId, ownerPlayerId: playerId };
    const [building] = await loadBuildings(tx, mine);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (!ctx.definitions.buildings.get(building.buildingType)?.garrison?.defensiveRadius) {
      throw new AppError(
        409,
        'NO_DEFENSIVE_SETTING',
        `A ${buildingName(ctx, building).toLowerCase()} has no defensive setting.`,
      );
    }
    await remember(
      tx,
      buildings,
      tx.update(buildings).set({ defensive }).where(eq(buildings.id, building.id)).returning(),
    );
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    const [changed] = await loadOwnedBuildings(ctx, tx, world.id, mine, now);
    if (!changed) throw new Error('Building could not be read back');
    return changed;
  });
}
