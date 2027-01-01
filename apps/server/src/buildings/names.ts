import { eq } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import type { CurrentPlayer, PublicBuilding } from '@vanguard/shared';
import { remember } from '../world/memory';
import { AppError } from '../api/errors';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { publishToWorld } from '../realtime/publish';
import { loadBuildings, toPublicBuilding } from './records';

/**
 * Names a capital or a warehouse (spec 7.2). Everyone sees the name, so administrators may
 * change it too. An empty name removes it.
 */
export async function nameBuilding(
  ctx: GameContext,
  world: WorldRow,
  player: Pick<CurrentPlayer, 'id' | 'role'>,
  buildingId: string,
  name: string,
): Promise<PublicBuilding> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const [building] = await loadBuildings(tx, {
      id: buildingId,
      worldId: world.id,
      ownerPlayerId: player.role === 'admin' ? undefined : player.id,
    });
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    const definition = ctx.definitions.buildings.get(building.buildingType);
    if (!definition?.effects && !definition?.storage && !definition?.exhibits) {
      throw new AppError(
        409,
        'NOT_NAMEABLE',
        'Only capitals, warehouses and museums can be named.',
      );
    }
    const change = { name: name || null };
    await remember(
      tx,
      buildings,
      tx.update(buildings).set(change).where(eq(buildings.id, building.id)).returning(),
    );
    const named = toPublicBuilding({ ...building, ...change }, now);
    await publishToWorld(tx, world.id, 'world.building.changed', named);
    return named;
  });
}
