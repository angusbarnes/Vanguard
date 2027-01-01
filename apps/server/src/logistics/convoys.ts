import { type Transaction, type WorldRow } from '@vanguard/db';
import { isStore, isWarehouse, tileCentre } from '@vanguard/game-engine';
import type { Convoy, sendConvoyRequestSchema } from '@vanguard/shared';
import type { z } from 'zod';
import { AppError } from '../api/errors';
import { findPlayerAccountId, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld } from '../world/commands';
import { buildingName } from '../buildings/construction';
import { loadBuildings, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { getGameTime } from '../clock/service';
import { observerOf } from '../visibility/knowledge';
import { readWorld } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';
import {
  launchConvoy,
  loadConvoys,
  loadConvoyStates,
  loadTrophiesIn,
  toConvoy,
  type ConvoyRecord,
} from './convoy-records';
import { cargoEntries, requireGoods, requireSpace } from './stock';

/** Sending goods from one store to another (spec 8.10). */

/** Every convoy in the world. What it carries is included for the player's own only. */
export async function listConvoys(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<Convoy[]> {
  return readWorld(ctx, async () => {
    const records = await loadConvoys(ctx.db, { worldId: world.id });
    const states = await loadConvoyStates(ctx.db, records);
    const now = await getGameTime(ctx, ctx.db, world.id);
    const observer = await observerOf(ctx.definitions, ctx.db, {
      worldId: world.id,
      playerId,
      now,
    });
    const isOwn = (c: ConvoyRecord) => observer.convoy(c, states.get(c.id)!.leg) === 'everything';
    const own = records.filter(isOwn);
    const trophies = await loadTrophiesIn(
      ctx.db,
      own.map((c) => c.inventoryAccountId),
    );
    return records.map((c) => toConvoy(c, states.get(c.id)!, isOwn(c) ? trophies : null));
  });
}

export async function sendConvoy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { fromBuildingId, toBuildingId, ...cargo }: z.output<typeof sendConvoyRequestSchema>,
): Promise<Convoy> {
  requireGoods(ctx.definitions, cargo);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const [from, to] = await loadStores(ctx, tx, world.id, playerId, now, [
      fromBuildingId,
      toBuildingId,
    ]);
    if (!from || !to) throw new Error('Both stores must be loaded');
    const [source, destination] = [await accountOf(ctx, tx, from), await accountOf(ctx, tx, to)];
    if (source === destination) {
      throw new AppError(
        409,
        'SAME_STORE',
        'All your capitals share the main inventory. Choose a warehouse.',
      );
    }
    const { maxPerPlayer } = ctx.definitions.config.convoy;
    const underWay = [...military.state.convoys.keys()].filter((id) => {
      const record = military.convoyRecords.get(id);
      return record?.ownerPlayerId === playerId && record.kind === 'transfer';
    });
    if (underWay.length >= maxPerPlayer) {
      throw new AppError(
        409,
        'CONVOY_LIMIT_REACHED',
        `You can have ${maxPerPlayer} convoys on the road at once.`,
      );
    }
    if (isWarehouse(ctx.definitions, to.buildingType)) await requireSpace(ctx, tx, to, cargo);

    const record = await launchConvoy(tx, military, {
      ownerId: playerId,
      kind: 'transfer',
      from: centreOf(from),
      to: { id: to.id, position: centreOf(to) },
      goods: cargo.goods,
      trophies: cargo.trophyIds.length,
    });
    await postTransaction(tx, {
      worldId: world.id,
      type: 'CONVOY_SENT',
      actorPlayerId: playerId,
      reference: { type: 'convoy', id: record.id },
      description: `Sent a convoy from ${placeOf(ctx, from)} to ${placeOf(ctx, to)}`,
      gameTime: now,
      entries: await cargoEntries(ctx, tx, cargo, source, record.inventoryAccountId),
    });
    await announceStore(tx, playerId, from, source);
    return toConvoy(
      record,
      military.state.convoys.get(record.id)!,
      await loadTrophiesIn(tx, [record.inventoryAccountId]),
    );
  });
}

export const centreOf = (b: BuildingRecord) => tileCentre({ x: b.tileX, y: b.tileY });

const placeOf = (ctx: GameContext, b: BuildingRecord) =>
  `${b.name ?? buildingName(ctx, b)} at (${b.tileX}, ${b.tileY})`;

/** Finished stores of a player, locked, in the order asked for. */
export async function loadStores(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
  ids: readonly string[],
): Promise<BuildingRecord[]> {
  const found = await loadBuildings(tx, { worldId, ownerPlayerId: playerId, ids: [...ids] });
  return ids.map((id) => {
    const store = found.find((b) => b.id === id);
    if (!store) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    const about = {
      type: store.buildingType,
      activeFrom: store.constructionCompletesAt.getTime(),
    };
    if (!isStore({ registry: ctx.definitions }, about, now)) {
      throw new AppError(
        409,
        'NOT_A_STORE',
        'Goods travel between finished warehouses and capitals.',
      );
    }
    return store;
  });
}

/** Where the goods of a store are: its own account, or the main inventory for a capital. */
export async function accountOf(
  ctx: GameContext,
  tx: Transaction,
  store: BuildingRecord,
): Promise<string> {
  if (isWarehouse(ctx.definitions, store.buildingType)) return store.inventoryAccountId;
  const accountId = await findPlayerAccountId(tx, store.worldId, store.ownerPlayerId);
  if (!accountId) throw new Error(`Player ${store.ownerPlayerId} has no account`);
  return accountId;
}

/** Tells a player that something was put into, or taken out of, one of their stores. */
export async function announceStore(
  tx: Transaction,
  playerId: string,
  store: BuildingRecord,
  accountId: string,
): Promise<void> {
  if (accountId === store.inventoryAccountId) {
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: store.id });
  } else {
    const balances = await getBalances(tx, accountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
  }
}
