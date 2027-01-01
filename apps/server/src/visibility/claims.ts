import type { DbExecutor, WorldRow } from '@vanguard/db';
import type { DefinitionRegistry } from '@vanguard/game-engine';
import type { ClaimsResponse } from '@vanguard/shared';
import { getGameTime } from '../clock/service';
import { loadBuildings, statusAt } from '../buildings/records';
import type { GameContext } from '../context';
import { readWorld } from '../world/queue';

/**
 * What everybody knows about the whole world, for placing buildings: which land
 * is protected, and how many there are of what is rare (spec 20.2).
 */
export const getClaims = (ctx: GameContext, world: WorldRow): Promise<ClaimsResponse> =>
  readWorld(ctx, async () =>
    claimsIn(ctx.definitions, ctx.db, world.id, await getGameTime(ctx, ctx.db, world.id)),
  );

/** Whether a building of this kind is part of the claims. */
export function isClaim(definitions: DefinitionRegistry, buildingType: string): boolean {
  const definition = definitions.buildings.get(buildingType);
  return definition?.effects != null || definition?.limit?.perWorld !== undefined;
}

export async function claimsIn(
  definitions: DefinitionRegistry,
  db: DbExecutor,
  worldId: string,
  now: number,
): Promise<ClaimsResponse> {
  const claims: ClaimsResponse = { capitals: [], standing: {} };
  for (const b of await loadBuildings(db, { worldId })) {
    const definition = definitions.buildings.get(b.buildingType);
    if (definition?.limit?.perWorld !== undefined) {
      claims.standing[b.buildingType] = (claims.standing[b.buildingType] ?? 0) + 1;
    }
    if (definition?.effects && statusAt(b, now) === 'active') {
      const { protectionRadius } = definition.effects;
      claims.capitals.push({ ownerId: b.ownerPlayerId, x: b.tileX, y: b.tileY, protectionRadius });
    }
  }
  return claims;
}
