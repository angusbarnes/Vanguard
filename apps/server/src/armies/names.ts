import type { WorldRow } from '@vanguard/db';
import { unitTotal } from '@vanguard/game-engine';
import type { Army } from '@vanguard/shared';
import { withMilitary } from '../world/commands';
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { ownArmy, ownView } from './orders';
import { randomName, setArmyName } from './units';

/**
 * Gives an army the name its owner chose, or a new random one if that is empty
 * (spec 12.3). Allowed at any time, because it changes nothing else.
 */
export async function nameArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  armyId: string,
  name: string,
): Promise<Army> {
  return inTurn(ctx, async (tx) => {
    const military = await withMilitary(ctx, tx, world.id, async (m) => {
      const { units } = ownArmy(m, playerId, armyId);
      await setArmyName(tx, m, armyId, name || randomName(m, playerId, unitTotal(units)));
    });
    return ownView(military, armyId);
  });
}
