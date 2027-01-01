import { assetBalances, assetInstances, type Transaction } from '@vanguard/db';
import {
  instanceMoves,
  netBalanceChanges,
  validateJournal,
  type JournalEntry,
} from '@vanguard/game-engine';
import { addRow, changeRow, memoryOf } from '../world/memory';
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

/**
 * Moves assets at once. Fails, and with it the turn, if somebody does not have
 * what they are to give. The journal is saved with everything else of the turn.
 */
export async function postTransaction(tx: Transaction, posting: LedgerPosting): Promise<void> {
  const { entries } = posting;
  validateJournal(entries);
  applyBalanceChanges(tx, entries);
  applyInstanceMoves(tx, entries);
  memoryOf(tx).write({
    transaction: {
      worldId: posting.worldId,
      transactionType: posting.type,
      actorPlayerId: posting.actorPlayerId,
      referenceType: posting.reference?.type ?? null,
      referenceId: posting.reference?.id ?? null,
      description: posting.description,
      gameTime: new Date(posting.gameTime),
    },
    entries: entries.map((e) => ({
      accountId: e.accountId,
      assetDefinitionId: e.assetId,
      quantityDelta: e.delta,
      uniqueAssetInstanceId: e.instanceId ?? null,
    })),
  });
  await announceStocks(tx, entries);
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

function applyBalanceChanges(tx: Transaction, entries: readonly JournalEntry[]): void {
  const { accounts, balances } = memoryOf(tx);
  for (const { accountId, assetId, delta } of netBalanceChanges(entries)) {
    // SYSTEM accounts are sources and sinks: journal only, no balance.
    if (accounts.get(accountId)?.accountType === 'SYSTEM') continue;
    const key = `${accountId}:${assetId}`;
    const held = balances.get(key);
    const quantity = (held?.quantity ?? 0) + delta;
    if (quantity < 0) {
      throw new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${assetId.replaceAll('_', ' ')}.`);
    }
    if (held) changeRow(tx, assetBalances, key, { quantity });
    else addRow(tx, assetBalances, { accountId, assetDefinitionId: assetId, quantity });
  }
}

function applyInstanceMoves(tx: Transaction, entries: readonly JournalEntry[]): void {
  const { instances } = memoryOf(tx);
  for (const { instanceId, from, to } of instanceMoves(entries)) {
    if (instances.get(instanceId)?.accountId !== from) {
      throw new AppError(409, 'ASSET_NOT_HELD', 'That asset is no longer held by the sender.');
    }
    changeRow(tx, assetInstances, instanceId, { accountId: to });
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
  const instance = addRow(tx, assetInstances, {
    assetDefinitionId: assetId,
    accountId: systemAccountId,
    instanceProperties: properties,
  });
  if (!instance) throw new Error('Asset instance insert returned no row');
  return instance.id;
}

/** Marks a unique asset that a posting has moved to a SYSTEM account as gone for good. */
export async function retireUniqueAsset(tx: Transaction, instanceId: string): Promise<void> {
  changeRow(tx, assetInstances, instanceId, { status: 'destroyed' });
}
