import { and, eq, inArray } from 'drizzle-orm';
import { assetInstances, buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  countOf,
  instanceTransferEntries,
  isWarehouse,
  isWithinRadius,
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
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../battles/military';
import { buildingName } from '../buildings/construction';
import {
  loadBuildings,
  loadOwnedBuildings,
  statusAt,
  type BuildingRecord,
} from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { loadFreeSpace } from './space';

/** What players do with their warehouses (spec 8.9). */

export async function requireWarehouse(
  ctx: GameContext,
  tx: Transaction,
  playerId: string,
  buildingId: string,
): Promise<BuildingRecord> {
  const [building] = await loadBuildings(
    tx,
    and(eq(buildings.id, buildingId), eq(buildings.ownerPlayerId, playerId)),
    { lock: true },
  );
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
  const [building] = await loadBuildings(
    tx,
    and(eq(buildings.id, buildingId), eq(buildings.ownerPlayerId, playerId)),
    { lock: true },
  );
  if (!building || !ctx.definitions.buildings.get(building.buildingType)?.exhibits) {
    return requireWarehouse(ctx, tx, playerId, buildingId);
  }
  if (Object.keys(goods).length > 0) {
    const name = buildingName(ctx, building).toLowerCase();
    throw new AppError(409, 'TROPHIES_ONLY', `A ${name} only takes trophies.`);
  }
  return building;
}

/** Whether a warehouse collects from, or supplies, the buildings around it. */
export async function setLogistics(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  { autoCollect, autoSupply }: SetLogisticsRequest,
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
    await tx
      .update(buildings)
      .set({
        autoCollect: autoCollect ?? building.autoCollect,
        autoSupply: autoSupply ?? building.autoSupply,
      })
      .where(eq(buildings.id, building.id));
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    const [changed] = await loadOwnedBuildings(
      ctx,
      tx,
      world.id,
      eq(buildings.id, buildingId),
      now,
    );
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
    const owned = await loadBuildings(
      tx,
      and(eq(buildings.worldId, world.id), eq(buildings.ownerPlayerId, playerId)),
    );
    if (!owned.some((b) => isInReach(ctx.definitions, b, warehouse, now))) {
      throw new AppError(
        409,
        'NO_CAPITAL_NEARBY',
        'There is no capital close by. Send a convoy instead.',
      );
    }
    if (direction === 'in') await requireSpace(ctx, tx, warehouse, cargo);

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
      buildings: await loadOwnedBuildings(ctx, tx, world.id, eq(buildings.id, buildingId), now),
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
) => {
  const radius = registry.buildings.get(capital.buildingType)?.effects?.collectionRadius;
  return (
    radius !== undefined &&
    statusAt(capital, now) === 'active' &&
    isWithinRadius(
      { x: capital.tileX, y: capital.tileY },
      { x: place.tileX, y: place.tileY },
      radius,
    )
  );
};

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

export async function requireSpace(
  ctx: GameContext,
  tx: Transaction,
  warehouse: BuildingRecord,
  cargo: Cargo,
): Promise<void> {
  const free = (await loadFreeSpace(ctx.definitions, tx, [warehouse])).get(warehouse.id) ?? 0;
  if (sizeOf(cargo) > free) {
    throw new AppError(
      409,
      'WAREHOUSE_FULL',
      `There is only room for ${free.toLocaleString('en')} more.`,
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
  const trophies = await tx
    .select()
    .from(assetInstances)
    .where(and(inArray(assetInstances.id, trophyIds), eq(assetInstances.accountId, from)));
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
