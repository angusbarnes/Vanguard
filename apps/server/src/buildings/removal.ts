import { randomInt } from 'node:crypto';
import { buildings, productionJobs, type Transaction, type WorldRow } from '@vanguard/db';
import {
  addUnits,
  assetName,
  distribute,
  instanceTransferEntries,
  isKeep,
  paidFor,
  salvageOf,
  splitContents,
  transferEntries,
  type Destination,
} from '@vanguard/game-engine';
import type { AssetAmounts, AssetBalances, RemovalResponse } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction, retireUniqueAsset } from '../assets/ledger';
import { loadPayingChoice } from '../assets/paying';
import { closeBankAccounts, deposit, loadVaults } from '../bank/accounts';
import type { Military } from '../battles/military';
import type { GameContext } from '../context';
import { loadTrophiesIn } from '../logistics/convoy-records';
import { forgetStore } from '../logistics/links';
import { isAtWork, loadWarehouses } from '../logistics/sources';
import { loadMainRoom, loadStoreRooms } from '../logistics/space';
import { publishChange, publishToPlayer, publishToWorld } from '../realtime/publish';
import { voidOffersFor } from '../trade/escrow';
import { runInWorld } from '../world/commands';
import { changeRow, memoryOf } from '../world/memory';
import { finishConstruction } from './construction';
import { cancelRepair, changingWork, isUnderSiege } from './damage';
import { closeAccounts } from './ownership';
import { reassignBuilders } from './projects';
import { loadBuildings, statusAt, type BuildingRecord } from './records';
import { closeSurroundings } from './surroundings';
import { endTradeOrders } from '../trade/orders';

/**
 * Taking a building down again (spec 7.8). A construction that is cancelled
 * gives back all that was paid for it; a finished building that is taken down
 * gives back part of its materials, and what is found in the rubble.
 */

type How = 'cancel' | 'dismantle';

export const cancelConstruction = (
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
) => remove(ctx, world, playerId, buildingId, 'cancel');

export const dismantleBuilding = (
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
) => remove(ctx, world, playerId, buildingId, 'dismantle');

async function remove(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  how: How,
): Promise<RemovalResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const building = await requireRemovable(ctx, tx, military, playerId, buildingId, how, now);
    const { definitions } = ctx;
    const definition = definitions.buildings.get(building.buildingType);
    if (!definition) throw new Error(`Unknown building ${building.buildingType}`);
    const { inventoryAccountId } = building;
    const name = `${definition.name} at (${building.tileX}, ${building.tileY})`;

    // What is set aside for trade comes back first, and so does what a repair cost.
    await voidOffersFor(ctx, tx, building.id, `The ${name} is being taken down.`, now);
    await endTradeOrders(ctx, tx, building, `The ${name} is being taken down.`, now);
    const repaired = await cancelRepair(ctx, tx, building, now);
    // What it has produced and earned so far is its owner's.
    const settled = how === 'dismantle' ? await closeAccounts(ctx, tx, repaired, now) : repaired;

    const { goods: held, units } = splitContents(
      definitions,
      await getBalances(tx, inventoryAccountId),
    );
    if (Object.keys(units).length > 0) {
      throw new AppError(409, 'UNITS_INSIDE', 'Move the units out of it first.');
    }
    if (definition.storage && Object.keys(held).length > 0) {
      throw new AppError(409, 'NOT_EMPTY', 'Move the goods out of it first.');
    }

    const salvage =
      how === 'dismantle' ? salvageOf(definitions, definition, settled.paidCost) : null;
    const { currency } = definitions.config.money;
    const { [currency]: coins = 0, ...materials } = salvage
      ? salvage.refund
      : paidFor(definition, settled.paidCost);
    const found = Object.fromEntries(
      Object.entries(salvage?.yields ?? {})
        .map(([id, { min, max }]) => [id, randomInt(min, max + 1)] as const)
        .filter(([, n]) => n > 0),
    );
    const returned = addUnits(materials, found);

    await closeSurroundings(ctx, tx, settled, now);
    await closeBankAccounts(ctx, tx, settled, 'sold', now);

    const construction = await getSystemAccountId(tx, world.id, 'construction');
    const places = await loadRefundPlaces(ctx, tx, settled, playerId, now);
    const trophies = await loadTrophiesIn(tx, [inventoryAccountId]);
    const vaults = coins > 0 ? await loadVaults(definitions, tx, world.id, playerId, now) : [];
    await postTransaction(tx, {
      worldId: world.id,
      type: how === 'cancel' ? 'CONSTRUCTION_CANCELLED' : 'DISMANTLED',
      actorPlayerId: playerId,
      reference: { type: 'building', id: settled.id },
      description: how === 'cancel' ? `Cancelled the ${name}` : `Took down the ${name}`,
      gameTime: now,
      entries: [
        ...putInto(ctx, places, inventoryAccountId, held),
        ...putInto(ctx, places, construction, returned),
        ...(coins > 0 ? deposit(definitions, vaults, coins, construction, 'exceed') : []),
        ...trophies.flatMap((t) =>
          instanceTransferEntries(inventoryAccountId, playerAccountId, t.assetDefinitionId, t.id),
        ),
        ...instanceTransferEntries(
          playerAccountId,
          construction,
          settled.buildingType,
          settled.assetInstanceId,
        ),
      ],
    });
    await retireUniqueAsset(tx, settled.assetInstanceId);

    for (const job of memoryOf(tx).jobs.by('building', settled.id))
      changeRow(tx, productionJobs, job.id, { status: 'lost' });
    await changingWork(ctx, tx, settled, now, settled.damagedAt === null, async () => {
      const at = new Date(now);
      changeRow(tx, buildings, settled.id, {
        status: 'destroyed',
        dismantled: true,
        health: 0,
        destroyedAt: at,
        defensive: false,
      });
    });

    await forgetStore(ctx, tx, settled, 'was taken down');
    await reassignBuilders(ctx, tx, { worldId: world.id, playerId }, now);
    publishChange(tx, 'building', settled);
    if (how === 'cancel' && definition.limit?.perWorld === 1) {
      await publishToWorld(tx, world.id, 'world.announcement', {
        message: `${settled.ownerName} has given up building the ${definition.name}.`,
      });
    }
    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: settled.id });
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return {
      goods: addUnits(held, returned) as AssetBalances,
      coins,
      balances,
    };
  });
}

/** The player's building, if it may be cancelled or taken down now. */
async function requireRemovable(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  playerId: string,
  buildingId: string,
  how: How,
  now: number,
): Promise<BuildingRecord> {
  let [building] = await loadBuildings(tx, { id: buildingId, ownerPlayerId: playerId });
  if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
  const finished = statusAt(building, now) === 'active';
  if (how === 'cancel' && finished) {
    throw new AppError(409, 'ALREADY_BUILT', 'It is finished. Take it down instead.');
  }
  if (how === 'dismantle') {
    if (!finished) {
      throw new AppError(409, 'BUILDING_NOT_READY', 'It is still under construction.');
    }
    building = await finishConstruction(ctx, tx, building);
  }
  // Nothing is saved from attackers by taking it down in front of them.
  if (isUnderSiege(ctx, military, building)) {
    throw new AppError(409, 'UNDER_SIEGE', 'Drive the attackers away first.');
  }
  return building;
}

/**
 * Where what comes back goes: the store that the player pays from, if they have
 * chosen one, then the main inventory, then their warehouses, the nearest first.
 */
async function loadRefundPlaces(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  playerId: string,
  now: number,
): Promise<Destination[]> {
  const { definitions } = ctx;
  const { worldId } = building;
  const main = await loadMainRoom(definitions, tx, { worldId, playerId });
  const distance = (b: BuildingRecord) =>
    Math.hypot(b.tileX - building.tileX, b.tileY - building.tileY);
  const warehouses = (await loadWarehouses(definitions, tx, worldId, playerId, now))
    .filter((w) => w.id !== building.id && isAtWork(w) && !isKeep(definitions, w.buildingType))
    .sort((a, b) => distance(a) - distance(b) || (a.id < b.id ? -1 : 1));
  const rooms = await loadStoreRooms(definitions, tx, warehouses);
  const places = [
    main,
    ...warehouses.map((w) => ({ accountId: w.inventoryAccountId, room: rooms.get(w.id)! })),
  ];
  const { goodsAccountId } = await loadPayingChoice(tx, worldId, playerId);
  return places.sort(
    (a, b) => Number(b.accountId === goodsAccountId) - Number(a.accountId === goodsAccountId),
  );
}

/** Ledger entries that put goods into the places, as far as there is room. All or nothing. */
function putInto(
  ctx: GameContext,
  places: readonly Destination[],
  fromAccountId: string,
  goods: AssetAmounts,
) {
  const { parts, left } = distribute(goods, places);
  const [lacking] = Object.entries(left).filter(([, n]) => n > 0);
  if (lacking) {
    const what = `${lacking[1].toLocaleString('en')} × ${assetName(ctx.definitions, lacking[0])}`;
    throw new AppError(
      409,
      'NO_ROOM',
      `There is no room for ${what}. Make room in your stores first.`,
    );
  }
  return parts.flatMap(({ to, goods: part }) => transferEntries(fromAccountId, to, part));
}
