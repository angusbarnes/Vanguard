import { inArray } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  addUnits,
  exhibitIncome,
  incomeBetween,
  transferEntries,
  unitTotal,
  type JournalEntry,
} from '@vanguard/game-engine';
import { getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { loadTrophiesIn } from '../logistics/convoy-records';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import { workedAt, type BuildingRecord } from './records';

/** Whether a finished building supplies its owner by itself (spec 8.6). */
export const hasIncome = (ctx: GameContext, b: BuildingRecord) => {
  const definition = ctx.definitions.buildings.get(b.buildingType);
  return b.status === 'active' && (!!definition?.incomePerDay || !!definition?.exhibits);
};

/**
 * Pays the income of one player's buildings up to `now`, as one ledger
 * transaction. `last_production_at` records until when a building has paid. A
 * museum earns according to the trophies in it now (spec 8.12).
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
  const trophies = await loadTrophiesIn(
    tx,
    input.buildings.map((b) => b.inventoryAccountId),
  );
  for (const b of input.buildings) {
    const definition = ctx.definitions.buildings.get(b.buildingType);
    if (!definition) continue;
    const start = b.constructionCompletesAt.getTime();
    const shown = trophies.filter((t) => t.accountId === b.inventoryAccountId).length;
    const income = incomeBetween(
      addUnits(definition.incomePerDay ?? {}, exhibitIncome(definition, shown)),
      {
        start,
        from: b.lastProductionAt?.getTime() ?? start,
        until: workedAt(ctx.definitions, b, now),
      },
    );
    // Still owed: the next run counts it. But an empty museum must not be paid for this time later.
    if (unitTotal(income) === 0 && !definition.exhibits) continue;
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
  if (entries.length === 0) return;
  const only = paying.length === 1;
  await postTransaction(tx, {
    worldId,
    type: 'INCOME',
    actorPlayerId: null,
    ...(only && { reference: { type: 'building', id: first.id } }),
    description: only
      ? `Income from ${first.name ?? buildingName(ctx, first)} at (${first.tileX}, ${first.tileY})`
      : `Income from ${paying.length} buildings`,
    gameTime: now,
    entries,
  });
  const balances = await getBalances(tx, playerAccountId);
  await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
}
