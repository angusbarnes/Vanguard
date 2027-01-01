import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  capitalRadius,
  capitalReaches,
  collectableGoods,
  collectionRefusal,
  distribute,
  isCollectedFor,
  isWarehouse,
  transferEntries,
  warehousesAround,
  yieldsGoods,
  type Destination,
  type JournalEntry,
} from '@vanguard/game-engine';
import type {
  AssetAmounts,
  AssetBalances,
  CollectAllRequest,
  CollectResponse,
} from '@vanguard/shared';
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
   * Where the goods of a building go: as much as fits into the first, the rest
   * into the next, and what is left stays. Without it, to the main inventory, which
   * has a limit for each item (spec 8.13).
   */
  destinationsOf?: (building: BuildingRecord, main: Destination) => readonly Destination[];
  automatic: boolean;
  /** Game time, ms. */
  now: number;
}

/**
 * Brings production up to date and moves all goods to the player, as one
 * ledger transaction. Writes nothing if there is nothing to collect.
 */
async function collect(ctx: GameContext, tx: Transaction, input: CollectInput) {
  const { now, playerAccountId } = input;
  const settled = await settleBuildings(ctx, tx, input.buildings, now);
  const states = await loadBuildingStates(ctx, tx, input.worldId, settled);
  const productionAccountId = await getSystemAccountId(tx, input.worldId, 'production');

  const main = await loadMainRoom(ctx.definitions, tx, input);
  const leftBehind: AssetBalances = {};
  const entries: JournalEntry[] = [];
  const collected: AssetBalances = {};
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

    const { parts, left } = distribute(
      input.amounts ?? available,
      input.destinationsOf?.(building, main) ?? [main],
    );
    for (const { to, goods } of parts) {
      entries.push(...transferEntries(accountId, to, goods));
      for (const [id, n] of Object.entries(goods)) collected[id] = (collected[id] ?? 0) + n;
    }
    for (const [id, n] of Object.entries(left)) leftBehind[id] = (leftBehind[id] ?? 0) + n;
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
  return { collected, leftBehind, balances };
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

/** Collects from one building (spec 8.4). */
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
      automatic: false,
      now,
    });
  });
}

/** Collects from all the player's buildings, or only those in range of one of their capitals. */
export async function collectFromAllBuildings(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  request: CollectAllRequest,
): Promise<CollectResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const owned = await loadBuildings(tx, { worldId: world.id, ownerPlayerId: playerId });
    let sources = owned.filter((b) => isCollectable(ctx, b, now));
    if (request.capitalId) {
      const capital = owned.find((b) => b.id === request.capitalId);
      if (!capital || !isCapital(ctx, capital, now)) {
        throw new AppError(404, 'CAPITAL_NOT_FOUND', 'You have no such active capital.');
      }
      sources = sources.filter((b) => isServedBy(ctx, b, [capital], now));
    }
    return collect(ctx, tx, {
      worldId: world.id,
      playerId,
      playerAccountId,
      buildings: sources,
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
 * Automatic collection (spec 8.3): every building close to a warehouse of its
 * owner that collects, or within the collection radius of one of their active
 * capitals, is collected, unless the owner has been away for too long. The
 * nearest warehouse with room comes first. A building that delivers to a store
 * (spec 8.14) is collected for that one alone, wherever it is: what does not fit, or
 * comes while the store is damaged, waits in the building. Capitals pay their income (spec 8.6)
 * in any case. Writes at most two ledger transactions per player.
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
  const collectors = all.filter(
    (b) => b.autoCollect && isAtWork(b) && statusAt(b, now) === 'active',
  );
  const warehousesFor = (b: BuildingRecord) =>
    warehousesAround(
      ctx.definitions,
      'collects',
      collectors.filter((w) => w.ownerPlayerId === b.ownerPlayerId),
      b,
    );
  const linked = new Map(all.map((b) => [b.id, b]));
  const delivers = (b: BuildingRecord) => {
    const store = linked.get(b.deliverToId ?? '');
    return store && isAtWork(store) && store.ownerPlayerId === b.ownerPlayerId ? [store] : [];
  };
  const isServed = (b: BuildingRecord) =>
    isCollectable(ctx, b, now) &&
    isCollectedFor(ctx.definitions, absences.get(b.ownerPlayerId) ?? null, realNow) &&
    (b.deliverToId !== null
      ? delivers(b).length > 0
      : warehousesFor(b).length > 0 || isServedBy(ctx, b, all, now));
  const relevant = all.filter((b) => isServed(b) || paysIncome(ctx, b));
  if (relevant.length === 0) return;

  const locked = await loadBuildings(tx, { ids: relevant.map((b) => b.id) });
  const byOwner = Map.groupBy(locked, (b) => b.ownerPlayerId);
  for (const playerId of [...byOwner.keys()].sort()) {
    const playerAccountId = await findPlayerAccountId(tx, event.worldId, playerId);
    if (!playerAccountId) throw new Error(`Player ${playerId} owns buildings but has no account`);
    const owned = byOwner.get(playerId) ?? [];
    const target = { worldId: event.worldId, playerId, playerAccountId, now };
    // Check again after waiting for the locks: a building may have changed hands.
    const served = owned.filter(isServed);
    if (served.length > 0) {
      const own = [
        ...new Set([
          ...collectors.filter((w) => w.ownerPlayerId === playerId),
          ...served.flatMap(delivers),
        ]),
      ];
      const rooms = await loadStoreRooms(ctx.definitions, tx, own);
      const stores = new Map<string, Destination>(
        own.map((w) => [w.id, { accountId: w.inventoryAccountId, room: rooms.get(w.id)! }]),
      );
      const into = (list: readonly BuildingRecord[]) => list.flatMap((w) => stores.get(w.id) ?? []);
      await collect(ctx, tx, {
        ...target,
        buildings: served,
        destinationsOf: (b, main) =>
          b.deliverToId !== null
            ? into(delivers(b))
            : [...into(warehousesFor(b)), ...(isServedBy(ctx, b, all, now) ? [main] : [])],
        automatic: true,
      });
    }
    await payIncome(ctx, tx, { ...target, buildings: owned.filter((b) => paysIncome(ctx, b)) });
  }
}

/** Whether a finished building holds goods, which excludes garrisons. */
const isCollectable = (ctx: GameContext, b: BuildingRecord, now: number) => {
  const definition = ctx.definitions.buildings.get(b.buildingType);
  return statusAt(b, now) === 'active' && !!definition && yieldsGoods(ctx.definitions, definition);
};

/** Whether a building is an active capital. */
const isCapital = (ctx: GameContext, b: BuildingRecord, now: number) =>
  statusAt(b, now) === 'active' && capitalRadius(ctx.definitions, b.buildingType) !== null;

/** Whether one of `candidates` is an active capital of the same owner with the building in range. */
const isServedBy = (
  ctx: GameContext,
  b: BuildingRecord,
  candidates: readonly BuildingRecord[],
  now: number,
) =>
  candidates.some(
    (c) =>
      c.ownerPlayerId === b.ownerPlayerId &&
      statusAt(c, now) === 'active' &&
      capitalReaches(ctx.definitions, c, b),
  );
