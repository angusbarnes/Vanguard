import { buildings, type Transaction } from '@vanguard/db';
import {
  distribute,
  hasIncome,
  incomeDue,
  transferEntries,
  type JournalEntry,
} from '@vanguard/game-engine';
import { changeRow } from '../world/memory';
import { getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { deposit, loadVaults } from '../bank/accounts';
import type { GameContext } from '../context';
import { loadTrophiesIn } from '../logistics/convoy-records';
import { loadMainRoom } from '../logistics/space';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import { workedAt, type BuildingRecord } from './records';

/** Whether a finished building supplies its owner by itself (spec 8.6). */
export const paysIncome = (ctx: GameContext, b: BuildingRecord) =>
  b.status === 'active' && hasIncome(ctx.definitions.buildings.get(b.buildingType));

/**
 * Pays the income of one player's buildings up to `now`, as one ledger
 * transaction. `last_production_at` records until when a building has paid. A
 * museum earns according to the trophies in it now (spec 8.12). Money that no account
 * has room for is lost, and so are goods that do not fit into the main inventory.
 * The buildings must be finished and have an income.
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
  const main = await loadMainRoom(ctx.definitions, tx, input);
  const entries: JournalEntry[] = [];
  const { currency } = ctx.definitions.config.money;
  let earned = 0;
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
    const due = incomeDue(definition, shown, {
      start,
      from: b.lastProductionAt?.getTime() ?? start,
      until: workedAt(ctx.definitions, b, now),
    });
    if (!due) continue;
    const { [currency]: money = 0, ...goods } = due;
    paying.push(b);
    for (const part of distribute(goods, [main]).parts) {
      entries.push(...transferEntries(source, part.to, part.goods));
    }
    earned += money;
  }
  const [first] = paying;
  if (!first) return;
  if (earned > 0) {
    const vaults = await loadVaults(ctx.definitions, tx, worldId, playerId, now);
    entries.push(...deposit(ctx.definitions, vaults, earned, source, 'lose'));
  }

  for (const { id } of paying) changeRow(tx, buildings, id, { lastProductionAt: new Date(now) });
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
