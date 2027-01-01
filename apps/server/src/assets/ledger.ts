import { and, eq, gte, sql } from 'drizzle-orm';
import {
  assetBalances,
  assetInstances,
  assetJournalEntries,
  assetTransactions,
  type Transaction,
} from '@vanguard/db';
import {
  instanceMoves,
  netBalanceChanges,
  validateJournal,
  type JournalEntry,
} from '@vanguard/game-engine';
import { memoryOf, remember } from '../world/memory';
import { AppError } from '../api/errors';
import { publishStocks, publishToPlayer } from '../realtime/publish';

/**
 * The asset ledger (spec 9.5). This is the only code that may change a
 * balance or the holder of a unique asset.
 *
 * It always runs inside the caller's database transaction, so a movement
 * commits or rolls back together with whatever caused it (spec 23.1).
 */

export type TransactionType =
  | 'GRANT'
  | 'CONSTRUCTION'
  | 'FOUNDING'
  | 'COLLECTION'
  | 'REPAIR'
  | 'REPAIR_CANCELLED'
  | 'PRODUCTION'
  | 'CONSUMPTION'
  | 'BUILDING_DESTROYED'
  | 'JOB_STARTED'
  | 'JOB_COMPLETED'
  | 'RESEARCH_STARTED'
  | 'UNIT_TRANSFER'
  | 'ARMY_DEPLOYED'
  | 'ARMY_UNITS_MOVED'
  | 'BATTLE_LOSSES'
  | 'SUPPLY'
  | 'STOCK_MOVED'
  | 'MARKET_SALE'
  | 'MARKET_PURCHASE'
  | 'MARKET_DELIVERY'
  | 'CONVOY_SENT'
  | 'CONVOY_ARRIVED'
  | 'CONVOY_RAIDED'
  | 'TOLL'
  | 'TROPHY'
  | 'TRADE_OFFER'
  | 'TRADE_ACCEPT'
  | 'TRADE_RETURN'
  | 'INCOME'
  | 'BANK_TRANSFER'
  | 'BANK_RAID'
  | 'BANK_DESTROYED'
  | 'SERVER_TARIFF'
  | 'ADMIN_ADJUSTMENT';

export interface LedgerPosting {
  worldId: string;
  type: TransactionType;
  /** The player who caused this; null when the game itself acted. */
  actorPlayerId: string | null;
  reference?: { type: string; id: string };
  description: string;
  /** Game time, ms. */
  gameTime: number;
  entries: readonly JournalEntry[];
}

export async function postTransaction(tx: Transaction, posting: LedgerPosting): Promise<number> {
  const { entries } = posting;
  validateJournal(entries);

  const [transaction] = await tx
    .insert(assetTransactions)
    .values({
      worldId: posting.worldId,
      transactionType: posting.type,
      actorPlayerId: posting.actorPlayerId,
      referenceType: posting.reference?.type ?? null,
      referenceId: posting.reference?.id ?? null,
      description: posting.description,
      gameTime: new Date(posting.gameTime),
    })
    .returning({ id: assetTransactions.id });
  if (!transaction) throw new Error('Ledger transaction insert returned no row');

  await tx.insert(assetJournalEntries).values(
    entries.map((e) => ({
      transactionId: transaction.id,
      accountId: e.accountId,
      assetDefinitionId: e.assetId,
      quantityDelta: e.delta,
      uniqueAssetInstanceId: e.instanceId ?? null,
    })),
  );

  await applyBalanceChanges(tx, entries);
  await applyInstanceMoves(tx, entries);
  await announceStocks(tx, entries);
  return transaction.id;
}

/** Tells owners which of their buildings something went into or out of, or that their money moved. */
async function announceStocks(tx: Transaction, entries: readonly JournalEntry[]) {
  const { buildings, bankAccounts } = memoryOf(tx);
  const accountIds = [...new Set(entries.map((e) => e.accountId))];
  const touched = accountIds.flatMap((id) => buildings.by('account', id));
  for (const [playerId, own] of Map.groupBy(touched, (b) => b.ownerPlayerId)) {
    await publishStocks(
      tx,
      playerId,
      own.map((b) => b.id),
    );
  }
  const holders = accountIds.flatMap((id) => bankAccounts.get(id)?.playerId ?? []);
  for (const playerId of new Set(holders))
    await publishToPlayer(tx, playerId, 'player.bank.changed', {});
}

async function applyBalanceChanges(tx: Transaction, entries: readonly JournalEntry[]) {
  const { accounts } = memoryOf(tx);
  // SYSTEM accounts are sources and sinks: journal only, no balance.
  const changes = netBalanceChanges(entries).filter(
    (c) => accounts.get(c.accountId)?.accountType !== 'SYSTEM',
  );
  const credits = changes.filter((c) => c.delta > 0);
  if (credits.length > 0) {
    await remember(
      tx,
      assetBalances,
      tx
        .insert(assetBalances)
        .values(
          credits.map(({ accountId, assetId, delta }) => ({
            accountId,
            assetDefinitionId: assetId,
            quantity: delta,
          })),
        )
        .onConflictDoUpdate({
          target: [assetBalances.accountId, assetBalances.assetDefinitionId],
          set: { quantity: sql`${assetBalances.quantity} + excluded.quantity` },
        })
        .returning(),
    );
  }
  for (const { accountId, assetId, delta } of changes) {
    if (delta > 0) continue;
    // Check and debit in one statement: the database has the last word about what there is.
    const debited = await remember(
      tx,
      assetBalances,
      tx
        .update(assetBalances)
        .set({ quantity: sql`${assetBalances.quantity} + ${delta}` })
        .where(
          and(
            eq(assetBalances.accountId, accountId),
            eq(assetBalances.assetDefinitionId, assetId),
            gte(assetBalances.quantity, -delta),
          ),
        )
        .returning(),
    );
    if (debited.length === 0) {
      throw new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${assetId.replaceAll('_', ' ')}.`);
    }
  }
}

async function applyInstanceMoves(tx: Transaction, entries: readonly JournalEntry[]) {
  for (const { instanceId, from, to } of instanceMoves(entries)) {
    const moved = await remember(
      tx,
      assetInstances,
      tx
        .update(assetInstances)
        .set({ accountId: to })
        .where(
          and(
            eq(assetInstances.id, instanceId),
            eq(assetInstances.accountId, from),
            eq(assetInstances.status, 'active'),
          ),
        )
        .returning(),
    );
    if (moved.length === 0) {
      throw new AppError(409, 'ASSET_NOT_HELD', 'That asset is no longer held by the sender.');
    }
  }
}

/**
 * Creates a unique asset in a SYSTEM account. It enters play when a posting
 * moves it to its first owner, so even creation is journaled.
 */
export async function createUniqueAsset(
  tx: Transaction,
  assetId: string,
  systemAccountId: string,
  properties: Record<string, unknown> = {},
): Promise<string> {
  const [instance] = await remember(
    tx,
    assetInstances,
    tx
      .insert(assetInstances)
      .values({
        assetDefinitionId: assetId,
        accountId: systemAccountId,
        instanceProperties: properties,
      })
      .returning(),
  );
  if (!instance) throw new Error('Asset instance insert returned no row');
  return instance.id;
}

/** Marks a unique asset that a posting has moved to a SYSTEM account as gone for good. */
export async function retireUniqueAsset(tx: Transaction, instanceId: string): Promise<void> {
  await remember(
    tx,
    assetInstances,
    tx
      .update(assetInstances)
      .set({ status: 'destroyed' })
      .where(eq(assetInstances.id, instanceId))
      .returning(),
  );
}
