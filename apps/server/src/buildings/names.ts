import { and, eq } from 'drizzle-orm';
import { buildings, type WorldRow } from '@vanguard/db';
import type { CurrentPlayer, PublicBuilding } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { publishToWorld } from '../realtime/publish';
import { loadBuildings, toPublicBuilding } from './records';

/**
 * Names a capital (spec 7.2). Everyone sees the name, so administrators may
 * change it too. An empty name removes it.
 */
export async function nameBuilding(
  ctx: GameContext,
  world: WorldRow,
  player: Pick<CurrentPlayer, 'id' | 'role'>,
  buildingId: string,
  name: string,
): Promise<PublicBuilding> {
  return ctx.db.transaction(async (tx) => {
    const [building] = await loadBuildings(
      tx,
      and(
        eq(buildings.id, buildingId),
        eq(buildings.worldId, world.id),
        player.role === 'admin' ? undefined : eq(buildings.ownerPlayerId, player.id),
      ),
      { lock: true },
    );
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (!ctx.definitions.buildings.get(building.buildingType)?.effects) {
      throw new AppError(409, 'NOT_A_CAPITAL', 'Only capitals can be named.');
    }
    const change = { name: name || null };
    await tx.update(buildings).set(change).where(eq(buildings.id, building.id));
    const named = toPublicBuilding(
      { ...building, ...change },
      await getGameTime(ctx, tx, world.id),
    );
    await publishToWorld(tx, world.id, 'world.building.changed', named);
    return named;
  });
}
