import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  capitalReaches,
  countOf,
  instanceTransferEntries,
  isKeep,
  isRecycler,
  isWarehouse,
  lacksRoomFor,
  roomFor,
  serviceRadius,
  transferEntries,
  type DefinitionRegistry,
  type JournalEntry,
  type StoreService,
} from '@vanguard/game-engine';
import type {
  BuildingCommandResponse,
  Cargo,
  OwnedBuilding,
  SetLogisticsRequest,
  moveStockRequestSchema,
} from '@vanguard/shared';
import type { z } from 'zod';
import { changeRow, memoryOf } from '../world/memory';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import { buildingName } from '../buildings/construction';
import {
  loadBuildings,
  loadOwnedBuildings,
  statusAt,
  type BuildingRecord,
} from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { loadMainRoom, loadStoreRooms } from './space';

/** What players do with their warehouses (spec 8.9). */

export async function requireWarehouse(
  ctx: GameContext,
  tx: Transaction,
  playerId: string,
  buildingId: string,
): Promise<BuildingRecord> {
  const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
  if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
  if (!isWarehouse(ctx.definitions, building.buildingType)) {
    const name = buildingName(ctx, building).toLowerCase();
    throw new AppError(409, 'NOT_A_WAREHOUSE', `A ${name} does not store goods.`);
  }
  return building;
}

/** A warehouse, or a museum if nothing but trophies is to be moved (spec 8.12). */
async function requireStoreFor(
  ctx: GameContext,
  tx: Transaction,
  playerId: string,
  buildingId: string,
  { goods }: Cargo,
): Promise<BuildingRecord> {
  const [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
  if (!building || !ctx.definitions.buildings.get(building.buildingType)?.exhibits) {
    return requireWarehouse(ctx, tx, playerId, buildingId);
  }
  if (Object.keys(goods).length > 0) {
    const name = buildingName(ctx, building).toLowerCase();
    throw new AppError(409, 'TROPHIES_ONLY', `A ${name} only takes trophies.`);
  }
  return building;
}

/**
 * Whether a warehouse collects from, or supplies, the buildings around it, and how
 * much it takes of each item. What is there above a new limit stays.
 */
export async function setLogistics(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  { autoCollect, autoSupply, itemLimits }: SetLogisticsRequest,
): Promise<OwnedBuilding> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const building = await requireWarehouse(ctx, tx, playerId, buildingId);
    const refuse = (service: StoreService, verb: string) => {
      if (serviceRadius(ctx.definitions, building.buildingType, service) !== null) return;
      const name = buildingName(ctx, building).toLowerCase();
      throw new AppError(409, 'NOT_AUTOMATIC', `A ${name} does not ${verb} by itself.`);
    };
    if (autoCollect) refuse('collects', 'collect');
    if (autoSupply) refuse('supplies', 'supply');
    for (const id of Object.keys(itemLimits ?? {})) {
      if (!ctx.definitions.resources.has(id) && !ctx.definitions.items.has(id)) {
        throw new AppError(400, 'UNKNOWN_ASSET', `"${id}" is not a resource or item.`);
      }
    }
    if (itemLimits && isKeep(ctx.definitions, building.buildingType)) {
      const name = buildingName(ctx, building).toLowerCase();
      throw new AppError(409, 'LOOT_ONLY', `What comes to a ${name} cannot be limited.`);
    }
    changeRow(tx, buildings, building.id, {
      autoCollect: autoCollect ?? building.autoCollect,
      autoSupply: autoSupply ?? building.autoSupply,
      itemLimits: itemLimits ?? building.itemLimits,
    });
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    const [changed] = await loadOwnedBuildings(ctx, tx, world.id, { id: buildingId }, now);
    if (!changed) throw new Error('Building could not be read back');
    return changed;
  });
}

/**
 * Moves things between the main inventory and a warehouse. The main inventory is
 * reached through a capital, so one must be close by; anywhere else it takes a
 * convoy. Trophies go on display in a museum in the same way.
 */
export async function moveStock(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  { direction, ...cargo }: z.output<typeof moveStockRequestSchema>,
): Promise<BuildingCommandResponse> {
  requireGoods(ctx.definitions, cargo);
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const warehouse = await requireStoreFor(ctx, tx, playerId, buildingId, cargo);
    if (statusAt(warehouse, now) !== 'active') {
      throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
    }
    const owned = await loadBuildings(tx, { worldId: world.id, ownerPlayerId: playerId });
    if (!owned.some((b) => isInReach(ctx.definitions, b, warehouse, now))) {
      throw new AppError(
        409,
        'NO_CAPITAL_NEARBY',
        'There is no capital close by. Send a convoy instead.',
      );
    }
    const owner = { worldId: world.id, playerId };
    await requireRoom(ctx, tx, owner, direction === 'in' ? warehouse : undefined, cargo);

    const [from, to] =
      direction === 'in'
        ? [playerAccountId, warehouse.inventoryAccountId]
        : [warehouse.inventoryAccountId, playerAccountId];
    const place = `${buildingName(ctx, warehouse)} at (${warehouse.tileX}, ${warehouse.tileY})`;
    await postTransaction(tx, {
      worldId: world.id,
      type: 'STOCK_MOVED',
      actorPlayerId: playerId,
      reference: { type: 'building', id: warehouse.id },
      description: `${direction === 'in' ? 'Stored in' : 'Taken out of'} ${place}`,
      gameTime: now,
      entries: await cargoEntries(ctx, tx, cargo, from, to),
    });
    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return {
      buildings: await loadOwnedBuildings(ctx, tx, world.id, { id: buildingId }, now),
      balances,
    };
  });
}

/** Whether a building is an active capital that serves this place. */
const isInReach = (
  registry: DefinitionRegistry,
  capital: BuildingRecord,
  place: BuildingRecord,
  now: number,
) => statusAt(capital, now) === 'active' && capitalReaches(registry, capital, place);

/** Refuses anything that is not a good, and nothing at all. */
export function requireGoods(registry: DefinitionRegistry, { goods, trophyIds }: Cargo): void {
  for (const id of Object.keys(goods)) {
    if (!registry.resources.has(id) && !registry.items.has(id)) {
      throw new AppError(400, 'UNKNOWN_ASSET', `"${id}" is not a resource or item.`);
    }
  }
  if (new Set(trophyIds).size !== trophyIds.length) {
    throw new AppError(400, 'LISTED_TWICE', 'Something is listed twice.');
  }
  if (Object.keys(goods).length + trophyIds.length === 0) {
    throw new AppError(400, 'NOTHING_CHOSEN', 'Choose something to move.');
  }
}

export const sizeOf = ({ goods, trophyIds }: Cargo): number => countOf(goods) + trophyIds.length;

/**
 * Refuses what there is no room for: in a warehouse or museum, or in the main
 * inventory, for which a capital stands. Nobody can put anything into a keep.
 */
export async function requireRoom(
  ctx: GameContext,
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  /** Undefined for the main inventory. */
  store: BuildingRecord | undefined,
  cargo: Cargo,
): Promise<void> {
  const { definitions } = ctx;
  const type = store && definitions.buildings.get(store.buildingType);
  if (!store || !(type?.storage || type?.exhibits)) {
    const { room } = await loadMainRoom(definitions, tx, owner);
    const full = lacksRoomFor(cargo.goods, room);
    if (!full) return;
    throw new AppError(
      409,
      'INVENTORY_FULL',
      `Your main inventory only has room for ${roomFor(room, full).toLocaleString('en')} more ${assetName(definitions, full).toLowerCase()}.`,
    );
  }
  if (isKeep(definitions, store.buildingType)) {
    throw new AppError(
      409,
      'LOOT_ONLY',
      `A ${type.name.toLowerCase()} only takes what was taken from others.`,
    );
  }
  if (isRecycler(definitions, store.buildingType) && cargo.trophyIds.length > 0) {
    throw new AppError(
      409,
      'GOODS_ONLY',
      `Everything in a ${type.name.toLowerCase()} is destroyed. It takes no trophies.`,
    );
  }
  const room = (await loadStoreRooms(definitions, tx, [store])).get(store.id);
  const free = room?.free ?? 0;
  if (!room || sizeOf(cargo) > free) {
    throw new AppError(
      409,
      'WAREHOUSE_FULL',
      `There is only room for ${free.toLocaleString('en')} more.`,
    );
  }
  const over = lacksRoomFor(cargo.goods, room);
  if (over) {
    throw new AppError(
      409,
      'ITEM_LIMIT_REACHED',
      `You have set a limit there: only ${roomFor(room, over).toLocaleString('en')} more ${assetName(definitions, over).toLowerCase()}.`,
    );
  }
}

/** Ledger entries that move goods and trophies between two accounts. */
export async function cargoEntries(
  ctx: GameContext,
  tx: Transaction,
  { goods, trophyIds }: Cargo,
  from: string,
  to: string,
): Promise<JournalEntry[]> {
  const entries = transferEntries(from, to, goods);
  if (trophyIds.length === 0) return entries;
  const { instances } = memoryOf(tx);
  const trophies = trophyIds
    .flatMap((id) => instances.get(id) ?? [])
    .filter((t) => t.accountId === from);
  if (
    trophies.length !== trophyIds.length ||
    trophies.some((t) => !ctx.definitions.trophies.has(t.assetDefinitionId))
  ) {
    throw new AppError(404, 'TROPHY_NOT_FOUND', 'You have no such trophy there.');
  }
  return [
    ...entries,
    ...trophies.flatMap((t) => instanceTransferEntries(from, to, t.assetDefinitionId, t.id)),
  ];
}

/** "50 × Iron, 1 × Medal". */
export const describeCargo = (registry: DefinitionRegistry, { goods, trophyIds }: Cargo): string =>
  [
    ...Object.entries(goods).map(([id, n]) => `${n} × ${assetName(registry, id)}`),
    ...(trophyIds.length > 0 ? [`${trophyIds.length} × trophy`] : []),
  ].join(', ');
