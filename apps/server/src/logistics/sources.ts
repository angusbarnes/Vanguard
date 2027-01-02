import { type Transaction } from '@vanguard/db';
import {
  drawFrom,
  fullestVaults,
  isMoney,
  isRecycler,
  isWarehouse,
  needName,
  payingStores,
  transferEntries,
  warehousesAround,
  type DefinitionRegistry,
  type JournalEntry,
  type Source,
} from '@vanguard/game-engine';
import type { Needs } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { findPlayerAccountId, getBalances, getBalancesByAccount } from '../assets/accounts';
import { loadPayingChoice } from '../assets/paying';
import { loadVaults, notEnoughCoins, payingVaults } from '../bank/accounts';
import { byAge, loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';

/** Where the things come from that players and their buildings use up (spec 8.8, 8.9). */

/** The main inventory of a player. */
async function mainInventory(tx: Transaction, worldId: string, playerId: string): Promise<Source> {
  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  return { accountId, holds: await getBalances(tx, accountId) };
}

/**
 * The finished warehouses of a player that things can be paid from, the oldest
 * first. Not one that destroys what is in it (spec 8.16).
 */
export async function loadWarehouses(
  registry: DefinitionRegistry,
  tx: Transaction,
  worldId: string,
  playerId: string,
  /** Game time, ms. */
  now: number,
): Promise<BuildingRecord[]> {
  const owned = await loadBuildings(tx, { worldId, ownerPlayerId: playerId });
  return owned
    .filter(
      (b) =>
        isWarehouse(registry, b.buildingType) &&
        !isRecycler(registry, b.buildingType) &&
        statusAt(b, now) === 'active',
    )
    .sort(byAge);
}

/** A damaged warehouse does nothing by itself. What is in it can still be had. */
export const isAtWork = (b: BuildingRecord): boolean => b.damagedAt === null;

async function toSources(tx: Transaction, stores: readonly BuildingRecord[]): Promise<Source[]> {
  const contents = await getBalancesByAccount(
    tx,
    stores.map((b) => b.inventoryAccountId),
  );
  return stores.map(({ inventoryAccountId: accountId }) => ({
    accountId,
    holds: contents.get(accountId) ?? {},
  }));
}

/**
 * The accounts for money, if any is needed, in the order in which they pay. An
 * order of the player is refused while the only one is frozen; a building that
 * works by itself finds nothing there.
 */
async function moneyFor(
  registry: DefinitionRegistry,
  tx: Transaction,
  { worldId, playerId }: { worldId: string; playerId: string },
  now: number,
  needs: Readonly<Needs>,
  ordered: boolean,
): Promise<Source[]> {
  const { currency } = registry.config.money;
  if (!needs[currency]) return [];
  const vaults = await loadVaults(registry, tx, worldId, playerId, now);
  const payers = ordered ? payingVaults(vaults) : fullestVaults(vaults.filter((v) => v.pays));
  return payers.map(({ accountId, balance }) => ({ accountId, holds: { [currency]: balance } }));
}

/** The main inventory, and every finished warehouse wherever it is. */
const storesOf = async (
  registry: DefinitionRegistry,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
): Promise<Source[]> => [
  await mainInventory(tx, worldId, playerId),
  ...(await toSources(tx, await loadWarehouses(registry, tx, worldId, playerId, now))),
];

/** The stores that a player's order is paid from, in the order in which they give. */
async function payingFor(
  registry: DefinitionRegistry,
  tx: Transaction,
  { worldId, playerId, now }: { worldId: string; playerId: string; now: number },
) {
  const { goodsAccountId } = await loadPayingChoice(tx, worldId, playerId);
  return payingStores(await storesOf(registry, tx, worldId, playerId, now), goodsAccountId);
}

/** What of a cost in goods the stores that the player pays from do not hold. */
export async function missingGoods(
  registry: DefinitionRegistry,
  tx: Transaction,
  who: { worldId: string; playerId: string; now: number },
  cost: Readonly<Needs>,
): Promise<Needs> {
  const { stores } = await payingFor(registry, tx, who);
  const goods = Object.entries(cost).filter(([id]) => !isMoney(registry, id));
  return drawFrom(registry, Object.fromEntries(goods), stores).missing;
}

/**
 * Ledger entries that pay for what a player orders (spec 8.8). Goods come from
 * the store that they have chosen and from no other, or from all stores, the
 * fullest first. A chosen store that they no longer have does not count. Money
 * works the same way, with accounts.
 */
export async function payForOrder(
  registry: DefinitionRegistry,
  tx: Transaction,
  who: { worldId: string; playerId: string; now: number },
  cost: Readonly<Needs>,
  toAccountId: string,
  /**
   * Goods that have just been bought for this order and lie in the main
   * inventory. They are used before anything else, wherever the player pays from.
   */
  delivered: Readonly<Record<string, number>> = {},
): Promise<JournalEntry[]> {
  const paying = await payingFor(registry, tx, who);
  let first: Source[] = [];
  let stores = paying.stores;
  if (Object.keys(delivered).length > 0) {
    const main = await mainInventory(tx, who.worldId, who.playerId);
    first = [{ accountId: main.accountId, holds: delivered }];
    // What lies there apart from that is used only if the main inventory pays.
    stores = stores.map((s) =>
      s.accountId === main.accountId ? { ...s, holds: without(s.holds, delivered) } : s,
    );
  }
  const sources = [
    ...first,
    ...stores,
    ...(await moneyFor(registry, tx, who, who.now, cost, true)),
  ];
  const where = paying.isChosen ? ' in the store that you pay from' : '';
  return payFrom(registry, sources, cost, toAccountId, where);
}

const without = (
  holds: Readonly<Record<string, number>>,
  taken: Readonly<Record<string, number>>,
) =>
  Object.fromEntries(Object.entries(holds).map(([id, n]) => [id, n - (taken[id] ?? 0)] as const));

/**
 * What a building works with: the store that it draws from and no other (spec
 * 8.14), or else the warehouses around it that are set to supply, the nearest
 * first, and then the main inventory. A damaged store gives nothing.
 */
export async function suppliesFor(
  registry: DefinitionRegistry,
  tx: Transaction,
  building: BuildingRecord,
  now: number,
  /** Needed only if money may be among them. */
  needs: Readonly<Needs> = {},
): Promise<Source[]> {
  const { worldId, ownerPlayerId } = building;
  const warehouses = (await loadWarehouses(registry, tx, worldId, ownerPlayerId, now)).filter(
    isAtWork,
  );
  const money = await moneyFor(
    registry,
    tx,
    { worldId, playerId: ownerPlayerId },
    now,
    needs,
    false,
  );
  if (building.drawFromId !== null) {
    const linked = warehouses.filter((w) => w.id === building.drawFromId);
    return [...(await toSources(tx, linked)), ...money];
  }
  const suppliers = warehouses.filter((w) => w.autoSupply);
  return [
    ...(await toSources(tx, warehousesAround(registry, 'supplies', suppliers, building))),
    await mainInventory(tx, worldId, ownerPlayerId),
    ...money,
  ];
}

/** Ledger entries that pay for something from the first sources that have it. */
export function payFrom(
  registry: DefinitionRegistry,
  sources: readonly Source[],
  needs: Readonly<Needs>,
  toAccountId: string,
  /** Added to the refusal when goods are missing. */
  where = '',
): JournalEntry[] {
  const { taken, missing } = drawFrom(registry, needs, sources);
  const [short] = Object.keys(missing);
  if (short) {
    if (isMoney(registry, short)) throw notEnoughCoins();
    const name = needName(registry, short).toLowerCase();
    throw new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${name}${where}.`);
  }
  return [...taken].flatMap(([from, amounts]) => transferEntries(from, toAccountId, amounts));
}
