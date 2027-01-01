import { eq, getTableColumns, sql } from 'drizzle-orm';
import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  countOf,
  fitInto,
  isCollectedFor,
  isWarehouse,
  isWithinRadius,
  splitContents,
  subtractUnits,
  transferEntries,
  warehousesAround,
  yieldsGoods,
  type JournalEntry,
} from '@vanguard/game-engine';
import type {
  AssetAmounts,
  AssetBalances,
  CollectAllRequest,
  CollectResponse,
} from '@vanguard/shared';
import { remember } from '../world/memory';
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
import { loadFreeSpace } from '../logistics/space';
import { getRealTimeAt } from '../clock/service';
import { loadAbsences } from '../realtime/presence';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { buildingName } from './construction';
import { hasIncome, payIncome } from './income';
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
   * into the next, and what is left stays. Without it, to the main inventory.
   */
  destinationsOf?: (building: BuildingRecord) => readonly Destination[];
  automatic: boolean;
  /** Game time, ms. */
  now: number;
}

interface Destination {
  accountId: string;
  /** How much more fits. It goes down as things arrive. */
  room: number;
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

  const main: Destination = { accountId: playerAccountId, room: Infinity };
  const entries: JournalEntry[] = [];
  const collected: AssetBalances = {};
  const sources: BuildingRecord[] = [];
  const producedUntil: { id: string; at: Date }[] = [];
  for (const building of settled) {
    const accountId = building.inventoryAccountId;
    const state = states.get(building.id);
    if (!state) throw new Error(`No state loaded for building ${building.id}`);
    // Units stay where they are (spec 12.2); only goods go to the player.
    const available = splitContents(ctx.definitions, state.inventory).goods;

    const production = productionAt(ctx.definitions, building, state, now);
    if (production) {
      for (const [assetId, n] of Object.entries(production.made)) {
        available[assetId] = (available[assetId] ?? 0) + n;
      }
      entries.push(...transferEntries(productionAccountId, accountId, production.made));
      if (production.lastProductionAt !== building.lastProductionAt?.getTime()) {
        producedUntil.push({ id: building.id, at: new Date(production.lastProductionAt) });
      }
    }

    const taken = input.amounts ?? available;
    for (const [assetId, quantity] of Object.entries(taken)) {
      if (ctx.definitions.units.has(assetId)) {
        throw new AppError(409, 'UNITS_NOT_COLLECTABLE', 'Units must be moved to a garrison.');
      }
      if (quantity > (available[assetId] ?? 0)) {
        throw new AppError(
          409,
          'INSUFFICIENT_ASSETS',
          `This building only holds ${available[assetId] ?? 0} ${assetName(ctx.definitions, assetId).toLowerCase()}.`,
        );
      }
    }
    let left: AssetBalances = taken;
    const moved: JournalEntry[] = [];
    for (const destination of input.destinationsOf?.(building) ?? [main]) {
      const part = fitInto(left, destination.room);
      destination.room -= countOf(part);
      moved.push(...transferEntries(accountId, destination.accountId, part));
      for (const [id, n] of Object.entries(part)) collected[id] = (collected[id] ?? 0) + n;
      left = subtractUnits(left, part);
    }
    if (moved.length > 0) sources.push(building);
    entries.push(...moved);
  }

  await saveProduction(tx, producedUntil);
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
  return {
    collected: Object.fromEntries(Object.entries(collected).filter(([, n]) => n > 0)),
    balances,
  };
}

/** In one statement, because there can be hundreds (spec 18.16). */
async function saveProduction(
  tx: Transaction,
  producedUntil: readonly { id: string; at: Date }[],
): Promise<void> {
  if (producedUntil.length === 0) return;
  const list = JSON.stringify(producedUntil);
  await remember(
    tx,
    buildings,
    tx
      .update(buildings)
      .set({ lastProductionAt: sql`produced.at` })
      .from(sql`json_to_recordset(${list}::json) as produced(id uuid, at timestamptz)`)
      .where(eq(buildings.id, sql`produced.id`))
      .returning(getTableColumns(buildings)),
  );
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
      if (!capital || !collectionRadius(ctx, capital, now)) {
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
 * nearest warehouse with room comes first. Capitals pay their income (spec 8.6)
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
  const isServed = (b: BuildingRecord) =>
    isCollectable(ctx, b, now) &&
    isCollectedFor(ctx.definitions, absences.get(b.ownerPlayerId) ?? null, realNow) &&
    (warehousesFor(b).length > 0 || isServedBy(ctx, b, all, now));
  const relevant = all.filter((b) => isServed(b) || hasIncome(ctx, b));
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
      const own = collectors.filter((w) => w.ownerPlayerId === playerId);
      const space = await loadFreeSpace(ctx.definitions, tx, own);
      const stores = new Map(
        own.map((w) => [w.id, { accountId: w.inventoryAccountId, room: space.get(w.id) ?? 0 }]),
      );
      const main = { accountId: playerAccountId, room: Infinity };
      await collect(ctx, tx, {
        ...target,
        buildings: served,
        destinationsOf: (b) => [
          ...warehousesFor(b).flatMap((w) => stores.get(w.id) ?? []),
          ...(isServedBy(ctx, b, all, now) ? [main] : []),
        ],
        automatic: true,
      });
    }
    await payIncome(ctx, tx, { ...target, buildings: owned.filter((b) => hasIncome(ctx, b)) });
  }
}

/** Whether a finished building holds goods, which excludes garrisons. */
const isCollectable = (ctx: GameContext, b: BuildingRecord, now: number) => {
  const definition = ctx.definitions.buildings.get(b.buildingType);
  return statusAt(b, now) === 'active' && !!definition && yieldsGoods(ctx.definitions, definition);
};

/** The building's own collection radius, if it is an active capital. */
const collectionRadius = (ctx: GameContext, b: BuildingRecord, now: number) =>
  statusAt(b, now) === 'active'
    ? ctx.definitions.buildings.get(b.buildingType)?.effects?.collectionRadius
    : undefined;

/** Whether one of `candidates` is an active capital of the same owner with the building in range. */
const isServedBy = (
  ctx: GameContext,
  b: BuildingRecord,
  candidates: readonly BuildingRecord[],
  now: number,
) =>
  candidates.some((c) => {
    const radius = c.ownerPlayerId === b.ownerPlayerId && collectionRadius(ctx, c, now);
    return radius
      ? isWithinRadius({ x: c.tileX, y: c.tileY }, { x: b.tileX, y: b.tileY }, radius)
      : false;
  });
