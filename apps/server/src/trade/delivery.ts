import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  distanceBetween,
  instanceTransferEntries,
  isStore,
  tileCentre,
  transferEntries,
  type BuildingState,
  type JournalEntry,
  type MapPoint,
} from '@vanguard/game-engine';
import { findPlayerAccountId } from '../assets/accounts';
import type { Military } from '../battles/military';
import type { GameContext } from '../context';
import { launchConvoy } from '../logistics/convoy-records';

/**
 * Bringing what was traded to its new owner (spec 10.5). Goods and trophies are
 * theirs from the moment of the trade, and travel by a convoy that the other
 * party leaves alone. Anyone else can raid it.
 */

export interface GoodsDelivery {
  offerId: string;
  giver: string;
  receiver: string;
  /** Holds the goods now. */
  fromAccountId: string;
  /** The giver's store; null for the main inventory. */
  fromBuildingId: string | null;
  /** The receiver's store; null for the main inventory. */
  toBuildingId: string | null;
  goods: Record<string, number>;
  trophies: readonly { id: string; assetId: string }[];
  /** Buildings that change hands in the same trade, so nothing should go there. */
  leaving: ReadonlySet<string>;
}

/** Sends the goods on their way. Returns the ledger entries that load the convoy. */
export async function deliverGoods(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  delivery: GoodsDelivery,
): Promise<JournalEntry[]> {
  const { goods, trophies, fromAccountId, giver, receiver } = delivery;
  if (Object.keys(goods).length + trophies.length === 0) return [];
  const route = await chooseRoute(ctx, tx, military, delivery);
  let into: string;
  if (route) {
    const convoy = await launchConvoy(tx, military, {
      ownerId: receiver,
      kind: 'trade',
      from: route.from,
      to: route.to,
      goods,
      trophies: trophies.length,
      tradeOfferId: delivery.offerId,
      safeFrom: giver,
    });
    into = convoy.inventoryAccountId;
  } else {
    // They have no store anywhere, so there is no way to go.
    const accountId = await findPlayerAccountId(tx, military.worldId, receiver);
    if (!accountId) throw new Error(`Player ${receiver} has no account`);
    into = accountId;
  }
  return [
    ...transferEntries(fromAccountId, into, goods),
    ...trophies.flatMap((t) => instanceTransferEntries(fromAccountId, into, t.assetId, t.id)),
  ];
}

/**
 * The way from the giver to the receiver. The main inventory is wherever there is
 * a capital, so the closest pair is chosen. A giver without a capital sends the
 * goods from their trading post; a receiver without one gets them in a warehouse.
 */
async function chooseRoute(
  ctx: GameContext,
  tx: Transaction,
  { state, now }: Military,
  { giver, receiver, fromBuildingId, toBuildingId, leaving }: GoodsDelivery,
): Promise<{ from: MapPoint; to: { id: string; position: MapPoint } } | null> {
  const definitionOf = (b: BuildingState) => ctx.definitions.buildings.get(b.type);
  const of = (playerId: string, test: (b: BuildingState) => boolean) =>
    [...state.buildings.values()].filter((b) => b.ownerId === playerId && test(b));
  const isCapital = (b: BuildingState) => b.activeFrom <= now && !!definitionOf(b)?.effects;

  const kept = of(receiver, (b) => isStore({ registry: ctx.definitions }, b, now)).filter(
    (b) => !leaving.has(b.id),
  );
  const chosen = kept.filter((b) => b.id === toBuildingId);
  const capitals = kept.filter(isCapital);
  const targets = chosen.length > 0 ? chosen : capitals.length > 0 ? capitals : kept;

  let starts: MapPoint[];
  if (fromBuildingId) {
    // Even if it is gone by now: the goods were set aside there.
    const [row] = await tx.select().from(buildings).where(eq(buildings.id, fromBuildingId));
    if (!row) throw new Error(`Building ${fromBuildingId} does not exist`);
    starts = [tileCentre({ x: row.tileX, y: row.tileY })];
  } else {
    const own = of(giver, isCapital);
    starts = (own.length > 0 ? own : of(giver, (b) => !!definitionOf(b)?.trading)).map(
      (b) => b.position,
    );
  }
  let best: { from: MapPoint; to: BuildingState; distance: number } | null = null;
  for (const from of starts) {
    for (const to of targets) {
      const distance = distanceBetween(from, to.position);
      if (!best || distance < best.distance) best = { from, to, distance };
    }
  }
  return best && { from: best.from, to: { id: best.to.id, position: best.to.position } };
}
