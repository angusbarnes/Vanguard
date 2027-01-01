import type { Transaction } from '@vanguard/db';
import { countOf, isRecycler, recycle, transferEntries } from '@vanguard/game-engine';
import { getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { deposit, loadVaults } from '../bank/accounts';
import { buildingName } from '../buildings/construction';
import { loadBuildings, statusAt } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { isAtWork } from './sources';

/**
 * Destroys an hour's worth of what is in every recovery centre (spec 8.16). It is
 * part of the hourly collection, which is routine: so the luck may not change when
 * the same hour happens again.
 */
export async function processWaste(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const { definitions } = ctx;
  const centres = (await loadBuildings(tx, { worldId })).filter(
    (b) => isRecycler(definitions, b.buildingType) && statusAt(b, now) === 'active' && isAtWork(b),
  );
  for (const centre of centres) {
    const rules = definitions.buildings.get(centre.buildingType)!.recycles!;
    const holds = await getBalances(tx, centre.inventoryAccountId);
    const { destroyed, coins } = recycle(rules, holds, { buildingId: centre.id, at: now });
    const count = countOf(destroyed);
    if (count === 0) continue;
    const entries = transferEntries(
      centre.inventoryAccountId,
      await getSystemAccountId(tx, worldId, 'consumption'),
      destroyed,
    );
    if (coins > 0) {
      const vaults = await loadVaults(definitions, tx, worldId, centre.ownerPlayerId, now);
      const mint = await getSystemAccountId(tx, worldId, 'mint');
      entries.push(...deposit(definitions, vaults, coins, mint, 'lose'));
    }
    await postTransaction(tx, {
      worldId,
      type: 'RECYCLING',
      actorPlayerId: null,
      reference: { type: 'building', id: centre.id },
      description: `${buildingName(ctx, centre)} at (${centre.tileX}, ${centre.tileY}): ${count} destroyed, ${coins} coins found`,
      gameTime: now,
      entries,
    });
    await publishToPlayer(tx, centre.ownerPlayerId, 'player.building.changed', {
      buildingId: centre.id,
    });
  }
}
