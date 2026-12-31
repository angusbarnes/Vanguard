import { and, eq, inArray } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import { includesBuilding, isWithinRadius } from '@vanguard/game-engine';
import type { GameContext } from '../context';
import { settleBuildings } from './jobs';
import { writeDownProduction } from './production';
import { loadBuildings, statusAt, type BuildingRecord } from './records';

/**
 * Writes down what the buildings around one with an aura have produced (spec
 * 7.6). An aura is worked out from the state of its building, so this must come
 * before every change that forgets a time in which it worked, or makes one up:
 * a repair, destruction, another owner, or being supplied again. When one is
 * damaged or runs out, nothing is forgotten, and there is nothing to do.
 *
 * Whoever owns the neighbours, because with a new owner of the aura others may
 * begin to profit from it.
 */
export async function closeSurroundings(
  ctx: GameContext,
  tx: Transaction,
  source: BuildingRecord,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const { definitions } = ctx;
  const auras = definitions.buildings
    .get(source.buildingType)
    ?.auras?.filter((a) => a.stat === 'production');
  if (!auras || auras.length === 0) return;
  const standing = await loadBuildings(tx, eq(buildings.worldId, source.worldId));
  const affected = standing.filter(
    (b) =>
      b.id !== source.id &&
      statusAt(b, now) === 'active' &&
      !!definitions.buildings.get(b.buildingType)?.production &&
      auras.some(
        ({ radius, on }) =>
          includesBuilding(definitions, on, b.buildingType) &&
          (radius === null ||
            isWithinRadius(
              { x: source.tileX, y: source.tileY },
              { x: b.tileX, y: b.tileY },
              radius,
            )),
      ),
  );
  if (affected.length === 0) return;
  const locked = await loadBuildings(
    tx,
    and(
      eq(buildings.worldId, source.worldId),
      inArray(
        buildings.id,
        affected.map((b) => b.id),
      ),
    ),
    { lock: true },
  );
  for (const building of await settleBuildings(ctx, tx, locked, now)) {
    await writeDownProduction(ctx, tx, building, now, 'Produced before a change nearby');
  }
}
