import { payingChoices, type DbExecutor, type Transaction } from '@vanguard/db';
import { addRow, changeRow, inWorld, memoryOf } from '../world/memory';
import { AUTOMATIC, MAIN_INVENTORY, type GoodsSource } from '@vanguard/shared';

/** What players have chosen to pay their orders from (spec 8.8, 9.8). */
export interface PayingChoice {
  /** Any account can pay, not only the one chosen last. */
  anyAccount: boolean;
  /** The store that goods come from; null for any. */
  goodsAccountId: string | null;
}

export async function loadPayingChoice(
  db: DbExecutor,
  worldId: string,
  playerId: string,
): Promise<PayingChoice> {
  const row = memoryOf(db).payingChoices.get(inWorld(worldId, playerId));
  return { anyAccount: row?.anyAccount ?? false, goodsAccountId: row?.goodsAccountId ?? null };
}

export async function savePayingChoice(
  tx: Transaction,
  worldId: string,
  playerId: string,
  change: Partial<PayingChoice>,
): Promise<void> {
  const key = inWorld(worldId, playerId);
  if (memoryOf(tx).payingChoices.get(key)) changeRow(tx, payingChoices, key, change);
  else addRow(tx, payingChoices, { worldId, playerId, ...change });
}

/** Where goods come from, as the player sees it. A store that they have lost does not count. */
export async function getGoodsSource(
  db: DbExecutor,
  worldId: string,
  playerId: string,
  /** The main inventory. */
  playerAccountId: string,
): Promise<GoodsSource> {
  const { goodsAccountId } = await loadPayingChoice(db, worldId, playerId);
  if (!goodsAccountId) return AUTOMATIC;
  if (goodsAccountId === playerAccountId) return MAIN_INVENTORY;
  const store = memoryOf(db)
    .buildings.by('account', goodsAccountId)
    .find((b) => b.ownerPlayerId === playerId && b.status !== 'destroyed');
  return store?.id ?? AUTOMATIC;
}
