import type { Transaction } from '@vanguard/db';
import {
  drawFrom,
  needName,
  transferEntries,
  type DefinitionRegistry,
  type JournalEntry,
  type Source,
} from '@vanguard/game-engine';
import type { Needs } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { findPlayerAccountId, getBalances } from '../assets/accounts';

/** Where a player's payments come from (spec 8.8). */

/** The main inventory of a player. */
export async function mainInventory(
  tx: Transaction,
  worldId: string,
  playerId: string,
): Promise<Source> {
  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  return { accountId, holds: await getBalances(tx, accountId) };
}

/** Ledger entries that pay for something from the first sources that have it. */
export function payFrom(
  registry: DefinitionRegistry,
  sources: readonly Source[],
  needs: Readonly<Needs>,
  toAccountId: string,
): JournalEntry[] {
  const { taken, missing } = drawFrom(registry, needs, sources);
  const [short] = Object.keys(missing);
  if (short) {
    const name = needName(registry, short).toLowerCase();
    throw new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${name}.`);
  }
  return [...taken].flatMap(([from, amounts]) => transferEntries(from, toAccountId, amounts));
}
