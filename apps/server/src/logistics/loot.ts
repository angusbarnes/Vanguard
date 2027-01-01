import type { Transaction } from '@vanguard/db';
import {
  distanceBetween,
  distribute,
  isKeep,
  tileCentre,
  transferEntries,
  type JournalEntry,
  type MapPoint,
} from '@vanguard/game-engine';
import type { AssetAmounts } from '@vanguard/shared';
import { getBalances, getSystemAccountId } from '../assets/accounts';
import { byId, loadBuildings, statusAt } from '../buildings/records';
import type { GameContext } from '../context';
import { publishStocks, publishToPlayer } from '../realtime/publish';
import { describeCargo } from './stock';
import { loadFreeSpace, loadMainRoom } from './space';

/** Where goods go that a player has taken from others (spec 8.13). */

export interface StoredLoot {
  /** Ledger entries that bring it there, and get rid of what fits nowhere. */
  entries: JournalEntry[];
  stored: AssetAmounts;
  lost: AssetAmounts;
  /** Tells the player about the stores that have changed. Call it after the entries are posted. */
  announce: () => Promise<void>;
}

/**
 * Loot goes into the closest keep with room, then into the next, and then into the
 * main inventory as far as that takes it. The rest is lost.
 */
export async function storeLoot(
  ctx: GameContext,
  tx: Transaction,
  {
    worldId,
    playerId,
    fromAccountId,
    goods,
    place,
    now,
    arrivingId,
  }: {
    worldId: string;
    playerId: string;
    /** Holds the goods now. */
    fromAccountId: string;
    goods: AssetAmounts;
    /** Where it was taken, or has arrived. */
    place: MapPoint;
    /** Game time, ms. */
    now: number;
    /** The convoy that brings it, if it came by one. */
    arrivingId?: string;
  },
): Promise<StoredLoot> {
  const owned = await loadBuildings(tx, { worldId, ownerPlayerId: playerId });
  const distance = (b: { tileX: number; tileY: number }) =>
    distanceBetween(tileCentre({ x: b.tileX, y: b.tileY }), place);
  const keeps = owned
    .filter((b) => isKeep(ctx.definitions, b.buildingType) && statusAt(b, now) === 'active')
    .sort((a, b) => distance(a) - distance(b) || byId(a, b));
  const space = await loadFreeSpace(ctx.definitions, tx, keeps, arrivingId);
  const main = await loadMainRoom(ctx.definitions, tx, { worldId, playerId }, arrivingId);
  const { parts, left } = distribute(goods, [
    ...keeps.map((b) => ({
      accountId: b.inventoryAccountId,
      room: { of: 'everything' as const, free: space.get(b.id) ?? 0 },
    })),
    main,
  ]);
  const stored = Object.fromEntries(
    Object.entries(goods)
      .map(([id, n]): [string, number] => [id, n - (left[id] ?? 0)])
      .filter(([, n]) => n > 0),
  );
  return {
    entries: [
      ...parts.flatMap((part) => transferEntries(fromAccountId, part.to, part.goods)),
      ...transferEntries(fromAccountId, await getSystemAccountId(tx, worldId, 'battle'), left),
    ],
    stored,
    lost: left,
    announce: async () => {
      const used = new Set(parts.map((p) => p.to));
      await publishStocks(
        tx,
        playerId,
        keeps.filter((b) => used.has(b.inventoryAccountId)).map((b) => b.id),
      );
      if (used.has(main.accountId)) {
        const balances = await getBalances(tx, main.accountId);
        await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
      }
    },
  };
}

/** Added to a message about loot, if some of it was lost for want of room. */
export const noRoomFor = (ctx: GameContext, lost: AssetAmounts): string =>
  Object.keys(lost).length === 0
    ? ''
    : ` There was no room for ${describeCargo(ctx.definitions, { goods: lost, trophyIds: [] })}.`;
