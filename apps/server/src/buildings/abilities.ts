import { and, eq, inArray, ne } from 'drizzle-orm';
import { buildings, type DbExecutor } from '@vanguard/db';
import type { BuildingDefinition } from '@vanguard/shared';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';

/**
 * Which of these players have a building with a certain ability that works: it
 * is finished and undamaged.
 */
export async function playersWithWorking(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  playerIds: readonly string[],
  test: (definition: BuildingDefinition) => boolean,
): Promise<Set<string>> {
  const types = [...ctx.definitions.buildings.values()].filter(test).map((d) => d.id);
  if (playerIds.length === 0 || types.length === 0) return new Set();
  const now = await getGameTime(ctx, db, worldId);
  const found = await db
    .select({
      owner: buildings.ownerPlayerId,
      completesAt: buildings.constructionCompletesAt,
      damagedAt: buildings.damagedAt,
    })
    .from(buildings)
    .where(
      and(
        eq(buildings.worldId, worldId),
        inArray(buildings.ownerPlayerId, [...playerIds]),
        inArray(buildings.buildingType, types),
        ne(buildings.status, 'destroyed'),
      ),
    );
  return new Set(
    found.filter((b) => b.damagedAt === null && b.completesAt.getTime() <= now).map((b) => b.owner),
  );
}
