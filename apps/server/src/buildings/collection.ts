import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  collectableGoods,
  collectionRefusal,
  deliveryStores,
  distribute,
  isCollectedFor,
  isWarehouse,
  transferEntries,
  yieldsGoods,
  type JournalEntry,
} from '@vanguard/game-engine';
import type { AssetAmounts, AssetBalances, CollectResponse } from '@vanguard/shared';
import { changeRow } from '../world/memory';
import { AppError } from '../api/errors';
import {
  ensurePlayerAccount,
  findPlayerAccountId,
  getBalances,
  getSystemAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import type { GameContext } from '../context';
import { isAtWork } from '../logistics/sources';
import { processWaste } from '../logistics/recycling';
import { loadMainRoom, loadStoreRooms } from '../logistics/space';
import { getRealTimeAt } from '../clock/service';
import { loadAbsences } from '../realtime/presence';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { buildingName } from './construction';
import { payIncome, paysIncome } from './income';
import { settleBuildings } from './jobs';
import { feedPopulations } from './population';
import { payUpkeep } from './upkeep';
import {
  loadBuildings,
  loadBuildingStates,
  productionAt,
  statusAt,
  type BuildingRecord,
} from './records';

/** Resource collection (spec 8.3 - 8.5). */

interface CollectInput {
  worldId: string;
  playerId: string;
  playerAccountId: string;
  /** Locked, finished or due to be finished, and all owned by the player. */
  buildings: readonly BuildingRecord[];
  /** Specific amounts to take; everything if omitted. */
  amounts?: AssetAmounts | undefined;
  /**
   * Stores of the player that are at work. The goods of a building go to those
   * that it delivers to (`deliveryStores`): as much as fits into the first, the
   * rest into the next, and what is left stays. Without any, they go to the main
   * inventory if a player asked for it, and otherwise stay.
   */
  stores: readonly BuildingRecord[];
  automatic: boolean;
  /** Game time, ms. */
  now: number;
}

/**
 * Brings production up to date and moves all goods to where they belong, as one
 * ledger transaction. Writes nothing if there is nothing to collect.
 */
async function collect(
  ctx: GameContext,
  tx: Transaction,
  input: CollectInput,
): Promise<CollectResponse> {
  const { now, playerAccountId } = input;
  const settled = await settleBuildings(ctx, tx, input.buildings, now);
  const states = await loadBuildingStates(ctx, tx, input.worldId, settled);
  const productionAccountId = await getSystemAccountId(tx, input.worldId, 'production');

  const main = await loadMainRoom(ctx.definitions, tx, input);
  const targets = new Map(
    settled.map((b) => [b.id, deliveryStores(ctx.definitions, b, input.stores)]),
  );
  const used = [...new Set([...targets.values()].flat())];
  const rooms = await loadStoreRooms(ctx.definitions, tx, used);
  const places = new Map(
    used.map((s) => [s.id, { accountId: s.inventoryAccountId, room: rooms.get(s.id)! }]),
  );
  const entries: JournalEntry[] = [];
  const collected: AssetBalances = {};
  const delivered: AssetBalances = {};
  const leftBehind: AssetBalances = {};
  const undelivered: AssetBalances = {};
  const add = (total: AssetBalances, goods: AssetAmounts) => {
    for (const [id, n] of Object.entries(goods)) total[id] = (total[id] ?? 0) + n;
  };
  const sources: BuildingRecord[] = [];
  const producedUntil: { id: string; at: Date }[] = [];
  for (const building of settled) {
    const accountId = building.inventoryAccountId;
    const state = states.get(building.id);
    if (!state) throw new Error(`No state loaded for building ${building.id}`);
    const production = productionAt(ctx.definitions, building, state, now);
    if (production) {
      entries.push(...transferEntries(productionAccountId, accountId, production.made));
      if (production.lastProductionAt !== building.lastProductionAt?.getTime()) {
        producedUntil.push({ id: building.id, at: new Date(production.lastProductionAt) });
      }
    }
    const available = collectableGoods(ctx.definitions, state.inventory, production?.made ?? {});
    if (input.amounts) requireCollectable(ctx, input.amounts, available);

    const stores = targets.get(building.id) ?? [];
    const toStores = stores.length > 0 || input.automatic;
    const { parts, left } = distribute(
      input.amounts ?? available,
      toStores ? stores.map((s) => places.get(s.id)!) : [main],
    );
    for (const { to, goods } of parts) {
      entries.push(...transferEntries(accountId, to, goods));
      add(toStores ? delivered : collected, goods);
    }
    add(toStores ? undelivered : leftBehind, left);
    if (parts.length > 0) sources.push(building);
  }

  for (const { id, at } of producedUntil) changeRow(tx, buildings, id, { lastProductionAt: at });
  if (entries.length > 0) {
    const only = sources.length === 1 ? sources[0] : undefined;
    const source = only
      ? `${buildingName(ctx, only)} at (${only.tileX}, ${only.tileY})`
      : `${sources.length} buildings`;
    await postTransaction(tx, {
      worldId: input.worldId,
      type: 'COLLECTION',
      actorPlayerId: input.automatic ? null : input.playerId,
      ...(only && { reference: { type: 'building', id: only.id } }),
      description: `${input.automatic ? 'Automatic collection' : 'Collected'} from ${source}`,
      gameTime: now,
      entries,
    });
  }
  const balances = await getBalances(tx, playerAccountId);
  if (entries.length > 0) {
    await publishToPlayer(tx, input.playerId, 'player.assets.changed', { balances });
  }
  return { collected, delivered, leftBehind, undelivered, balances };
}

/** Refuses amounts that the building does not hold, and units. */
function requireCollectable(ctx: GameContext, wanted: AssetAmounts, available: AssetBalances) {
  const refusal = collectionRefusal(ctx.definitions, wanted, available);
  if (!refusal) return;
  if (refusal.code === 'UNITS_NOT_COLLECTABLE') {
    throw new AppError(409, refusal.code, 'Units must be moved to a garrison.');
  }
  const name = assetName(ctx.definitions, refusal.assetId).toLowerCase();
  throw new AppError(409, refusal.code, `This building only holds ${refusal.held} ${name}.`);
}

/** Collects from one building to the main inventory, wherever it delivers to (spec 8.4). */
export async function collectFromBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  amounts?: AssetAmounts,
): Promise<CollectResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (statusAt(building, now) !== 'active') {
      throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
    }
    if (isWarehouse(ctx.definitions, building.buildingType)) {
      throw new AppError(409, 'IS_A_WAREHOUSE', 'Take goods out of a warehouse instead.');
    }
    return collect(ctx, tx, {
      worldId: world.id,
      playerId,
      playerAccountId,
      buildings: [building],
      amounts,
      stores: [],
      automatic: false,
      now,
    });
  });
}

/**
 * Does for all of a player's buildings at once what the hourly collection does,
 * and brings the goods of those without a store to the main inventory (spec 8.4).
 */
export async function collectFromAllBuildings(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<CollectResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const owned = await loadBuildings(tx, { worldId: world.id, ownerPlayerId: playerId });
    return collect(ctx, tx, {
      worldId: world.id,
      playerId,
      playerAccountId,
      buildings: owned.filter((b) => isCollectable(ctx, b, now)),
      stores: storesAtWork(ctx, owned, now),
      automatic: false,
      now,
    });
  });
}

/**
 * Handler for AUTO_COLLECTION, once per game hour. Buildings with an upkeep are
 * fed and people eat afterwards, so that what was just collected is there for them.
 */
export async function runAutoCollection(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  await collectAutomatically(ctx, tx, event);
  await processWaste(ctx, tx, event.worldId, event.dueGameTime);
  await payUpkeep(ctx, tx, event.worldId, event.dueGameTime);
  await feedPopulations(ctx, tx, event.worldId, event.dueGameTime);
}

/**
 * Handler for OFFLINE_COLLECTION, the last collection for a player who is away.
 * It comes exactly when the time is up, between two hourly ones. Should the
 * player be back by then, it is only one more collection.
 */
export const runOfflineCollection = (ctx: GameContext, tx: Transaction, event: DueEvent) =>
  collectAutomatically(ctx, tx, event, event.entityId);

/**
 * Automatic collection (spec 8.3): the goods of every building go to the store
 * that it delivers to (spec 8.14), or else to the warehouses of its owner around it
 * that collect (spec 8.9), unless the owner has been away for too long. What does
 * not fit waits in the building, and a building without such a store is left alone.
 * Capitals pay their income (spec 8.6) in any case. Writes at most two ledger
 * transactions per player.
 */
async function collectAutomatically(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
  onlyPlayerId?: string,
): Promise<void> {
  const now = event.dueGameTime;
  const all = await loadBuildings(tx, {
    worldId: event.worldId,
    ownerPlayerId: onlyPlayerId,
  });
  const absences = await loadAbsences(tx, event.worldId);
  // Time away is counted on the real clock (spec 5.6).
  const realNow = event.dueRealTime ?? (await getRealTimeAt(tx, event.worldId, now));
  const byOwner = Map.groupBy(all, (b) => b.ownerPlayerId);
  for (const playerId of [...byOwner.keys()].sort()) {
    const owned = byOwner.get(playerId) ?? [];
    const stores = storesAtWork(ctx, owned, now);
    const served = isCollectedFor(ctx.definitions, absences.get(playerId) ?? null, realNow)
      ? owned.filter(
          (b) =>
            isCollectable(ctx, b, now) && deliveryStores(ctx.definitions, b, stores).length > 0,
        )
      : [];
    const earning = owned.filter((b) => paysIncome(ctx, b));
    if (served.length + earning.length === 0) continue;
    const playerAccountId = await findPlayerAccountId(tx, event.worldId, playerId);
    if (!playerAccountId) throw new Error(`Player ${playerId} owns buildings but has no account`);
    const target = { worldId: event.worldId, playerId, playerAccountId, now };
    if (served.length > 0) {
      await collect(ctx, tx, { ...target, buildings: served, stores, automatic: true });
    }
    await payIncome(ctx, tx, { ...target, buildings: earning });
  }
}

/** Whether a finished building holds goods, which excludes garrisons. */
const isCollectable = (ctx: GameContext, b: BuildingRecord, now: number) => {
  const definition = ctx.definitions.buildings.get(b.buildingType);
  return statusAt(b, now) === 'active' && !!definition && yieldsGoods(ctx.definitions, definition);
};

/** The stores that take goods now: finished and not damaged. */
const storesAtWork = (ctx: GameContext, owned: readonly BuildingRecord[], now: number) =>
  owned.filter(
    (b) =>
      isWarehouse(ctx.definitions, b.buildingType) && statusAt(b, now) === 'active' && isAtWork(b),
  );
