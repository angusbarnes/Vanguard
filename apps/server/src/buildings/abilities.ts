import { type DbExecutor } from '@vanguard/db';
import type { BuildingDefinition } from '@vanguard/shared';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { memoryOf } from '../world/memory';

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
  const now = await getGameTime(ctx, db, worldId);
  const { buildings } = memoryOf(db);
  const found = playerIds
    .flatMap((id) => buildings.by('owner', id))
    .filter((b) => {
      const definition = ctx.definitions.buildings.get(b.buildingType);
      return b.worldId === worldId && b.status !== 'destroyed' && definition && test(definition);
    });
  return new Set(
    found
      .filter((b) => b.damagedAt === null && b.constructionCompletesAt.getTime() <= now)
      .map((b) => b.ownerPlayerId),
  );
}
