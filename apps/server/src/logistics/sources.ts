import { and, eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  drawFrom,
  isMoney,
  isWarehouse,
  needName,
  transferEntries,
  warehousesAround,
  type DefinitionRegistry,
  type JournalEntry,
  type Source,
} from '@vanguard/game-engine';
import type { Needs } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { findPlayerAccountId, getBalances, getBalancesByAccount } from '../assets/accounts';
import { loadVaults, payingVault } from '../bank/accounts';
import { byAge, loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';

/** Where the things come from that players and their buildings use up (spec 8.8, 8.9). */

/** The main inventory of a player. */
async function mainInventory(tx: Transaction, worldId: string, playerId: string): Promise<Source> {
  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  return { accountId, holds: await getBalances(tx, accountId) };
}

/** The finished warehouses of a player, the oldest first. */
export async function loadWarehouses(
  registry: DefinitionRegistry,
  tx: Transaction,
  worldId: string,
  playerId: string,
  /** Game time, ms. */
  now: number,
): Promise<BuildingRecord[]> {
  const owned = await loadBuildings(
    tx,
    and(eq(buildings.worldId, worldId), eq(buildings.ownerPlayerId, playerId)),
  );
  return owned
    .filter((b) => isWarehouse(registry, b.buildingType) && statusAt(b, now) === 'active')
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
 * The account for money, if any is needed. An order of the player is refused
 * while it is frozen; a building that works by itself finds nothing there.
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
  if (!ordered && vaults[0]?.frozen) return [];
  const { accountId, balance } = payingVault(vaults);
  return [{ accountId, holds: { [currency]: balance } }];
}

/**
 * What a player pays from when they order something: the main inventory, and
 * then every warehouse wherever it is, the oldest first. Money comes from the
 * account that they have chosen, and from no other.
 */
export async function purseOf(
  registry: DefinitionRegistry,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
  cost: Readonly<Needs>,
): Promise<Source[]> {
  return [
    await mainInventory(tx, worldId, playerId),
    ...(await toSources(tx, await loadWarehouses(registry, tx, worldId, playerId, now))),
    ...(await moneyFor(registry, tx, { worldId, playerId }, now, cost, true)),
  ];
}

/**
 * What a building works with: the warehouses around it that are set to supply,
 * the nearest first, and then the main inventory.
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
  const warehouses = await loadWarehouses(registry, tx, worldId, ownerPlayerId, now);
  const suppliers = warehouses.filter((w) => w.autoSupply && isAtWork(w));
  return [
    ...(await toSources(tx, warehousesAround(registry, 'supplies', suppliers, building))),
    await mainInventory(tx, worldId, ownerPlayerId),
    ...(await moneyFor(registry, tx, { worldId, playerId: ownerPlayerId }, now, needs, false)),
  ];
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
    const where = isMoney(registry, short) ? ' in the account that you pay from' : '';
    throw new AppError(409, 'INSUFFICIENT_ASSETS', `Not enough ${name}${where}.`);
  }
  return [...taken].flatMap(([from, amounts]) => transferEntries(from, toAccountId, amounts));
}
