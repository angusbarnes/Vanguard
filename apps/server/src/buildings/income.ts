import { inArray } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  incomeBetween,
  transferEntries,
  unitTotal,
  type JournalEntry,
} from '@vanguard/game-engine';
import { getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import type { BuildingRecord } from './records';

/** Whether a finished building supplies its owner by itself (spec 8.6). */
export const hasIncome = (ctx: GameContext, b: BuildingRecord) =>
  b.status === 'active' && !!ctx.definitions.buildings.get(b.buildingType)?.incomePerDay;

/**
 * Pays the income of one player's buildings up to `now`, as one ledger
 * transaction. `last_production_at` records until when a building has paid.
 * The buildings must be locked and pass `hasIncome`.
 */
export async function payIncome(
  ctx: GameContext,
  tx: Transaction,
  input: {
    worldId: string;
    playerId: string;
    playerAccountId: string;
    buildings: readonly BuildingRecord[];
    /** Game time, ms. */
    now: number;
  },
): Promise<void> {
  const { worldId, playerId, playerAccountId, now } = input;
  const source = await getSystemAccountId(tx, worldId, 'production');
  const entries: JournalEntry[] = [];
  const paying: BuildingRecord[] = [];
  for (const b of input.buildings) {
    const start = b.constructionCompletesAt.getTime();
    const income = incomeBetween(
      ctx.definitions.buildings.get(b.buildingType)?.incomePerDay ?? {},
      {
        start,
        from: b.lastProductionAt?.getTime() ?? start,
        until: now,
      },
    );
    if (unitTotal(income) === 0) continue; // Still owed: the next run counts it.
    paying.push(b);
    entries.push(...transferEntries(source, playerAccountId, income));
  }
  const [first] = paying;
  if (!first) return;

  await tx
    .update(buildings)
    .set({ lastProductionAt: new Date(now) })
    .where(
      inArray(
        buildings.id,
        paying.map((b) => b.id),
      ),
    );
  const only = paying.length === 1;
  await postTransaction(tx, {
    worldId,
    type: 'INCOME',
    actorPlayerId: null,
    ...(only && { reference: { type: 'building', id: first.id } }),
    description: only
      ? `Income from ${first.name ?? buildingName(ctx, first)} at (${first.tileX}, ${first.tileY})`
      : `Income from ${paying.length} capitals`,
    gameTime: now,
    entries,
  });
  const balances = await getBalances(tx, playerAccountId);
  await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
}
