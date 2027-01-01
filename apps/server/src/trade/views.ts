import { and, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import {
  assetAccounts,
  assetInstances,
  buildings,
  players,
  playerSettings,
  tradeOfferLines,
  tradeOffers,
  type DbExecutor,
  type TradeOfferLineRow,
  type TradeOfferRow,
  type WorldRow,
} from '@vanguard/db';
import {
  trophyPropertiesSchema,
  type PlayerSummary,
  type Trade,
  type TradeParty,
  type TradeSideView,
} from '@vanguard/shared';
import { getGameTimeAtReal } from '../clock/service';
import { playersWithWorking } from '../buildings/abilities';
import type { GameContext } from '../context';
import { readWorld } from '../world/queue';

/** What players see of trades and of each other (spec 10). */

/** How many closed offers are listed besides the open ones. */
const HISTORY_LENGTH = 30;

async function loadParties(
  db: DbExecutor,
  ids: readonly string[],
): Promise<Map<string, TradeParty>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: players.id,
      username: players.username,
      displayName: playerSettings.displayName,
      colour: players.colour,
    })
    .from(players)
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(inArray(players.id, [...ids]));
  return new Map(
    rows.map((r) => [r.id, { id: r.id, name: r.displayName ?? r.username, colour: r.colour }]),
  );
}

/** Everyone else in the world, and whether they could accept an offer now. */
export async function listPlayers(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<PlayerSummary[]> {
  const joined = await ctx.db
    .select({ id: assetAccounts.ownerPlayerId })
    .from(assetAccounts)
    .where(
      and(
        eq(assetAccounts.worldId, world.id),
        eq(assetAccounts.accountType, 'PLAYER'),
        ne(assetAccounts.ownerPlayerId, playerId),
      ),
    );
  const ids = joined.flatMap((a) => a.id ?? []);
  const parties = await loadParties(ctx.db, ids);
  const posts = await readWorld(ctx, () => playersWithTradingPost(ctx, ctx.db, world.id, ids));
  return [...parties.values()]
    .map((p) => ({ ...p, canTrade: posts.has(p.id) }))
    .sort((a, z) => a.name.localeCompare(z.name));
}

/** Which of these players have a finished, undamaged trading post (spec 10.3). */
export const playersWithTradingPost = (
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  playerIds: readonly string[],
): Promise<Set<string>> => playersWithWorking(ctx, db, worldId, playerIds, (d) => !!d.trading);

/** Turns offer rows into what those who can see them may know. */
export async function toTrades(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  offers: readonly TradeOfferRow[],
): Promise<Trade[]> {
  if (offers.length === 0) return [];
  const lines = await db
    .select()
    .from(tradeOfferLines)
    .where(
      inArray(
        tradeOfferLines.tradeOfferId,
        offers.map((o) => o.id),
      ),
    )
    .orderBy(tradeOfferLines.id);
  const buildingIds = [
    ...lines.flatMap((l) => (l.assetInstanceId && l.buildingId) || []),
    ...offers.flatMap((o) => [o.goodsFromBuildingId ?? [], o.goodsToBuildingId ?? []].flat()),
  ];
  const places = new Map(
    buildingIds.length === 0
      ? []
      : (await db.select().from(buildings).where(inArray(buildings.id, buildingIds))).map((b) => [
          b.id,
          {
            id: b.id,
            buildingType: b.buildingType,
            name: b.name,
            x: b.tileX,
            y: b.tileY,
          },
        ]),
  );
  const trophyIds = lines.flatMap((l) =>
    l.assetInstanceId && ctx.definitions.trophies.has(l.assetDefinitionId)
      ? [l.assetInstanceId]
      : [],
  );
  const trophies = new Map(
    trophyIds.length === 0
      ? []
      : (await db.select().from(assetInstances).where(inArray(assetInstances.id, trophyIds))).map(
          (i) => [i.id, trophyPropertiesSchema.parse(i.instanceProperties)],
        ),
  );
  const parties = await loadParties(db, [
    ...new Set(offers.flatMap((o) => [o.sellerPlayerId, o.recipientPlayerId ?? []].flat())),
  ]);
  const party = (id: string): TradeParty => {
    const found = parties.get(id);
    if (!found) throw new Error(`Player ${id} of a trade offer is missing`);
    return found;
  };

  const sideOf = (rows: readonly TradeOfferLineRow[]): TradeSideView => {
    const side: TradeSideView = { goods: {}, units: {}, buildings: [], trophies: [] };
    for (const l of rows) {
      const id = l.assetDefinitionId;
      if (ctx.definitions.buildings.has(id)) {
        const place = places.get(l.buildingId ?? '');
        if (place) side.buildings.push(place);
      } else if (ctx.definitions.trophies.has(id)) {
        const properties = trophies.get(l.assetInstanceId ?? '');
        if (properties) {
          side.trophies.push({ instanceId: l.assetInstanceId!, assetId: id, properties });
        }
      } else {
        const amounts = ctx.definitions.units.has(id) ? side.units : side.goods;
        amounts[id] = (amounts[id] ?? 0) + l.quantity;
      }
    }
    return side;
  };

  const realNow = ctx.wallClock.now().getTime();
  // Over, even if the worker has not come round to it.
  const isOverdue = (o: TradeOfferRow) => o.status === 'open' && o.expiresAt.getTime() <= realNow;
  // `closedAt` is game time, like the rest of the history.
  const lapsedAt = new Map<string, Date>();
  for (const o of offers.filter(isOverdue)) {
    lapsedAt.set(o.id, new Date(await getGameTimeAtReal(db, worldId, o.expiresAt.getTime())));
  }
  return offers.map((o) => {
    const own = lines.filter((l) => l.tradeOfferId === o.id);
    const overdue = isOverdue(o);
    return {
      id: o.id,
      status: overdue ? 'expired' : o.status,
      seller: party(o.sellerPlayerId),
      recipient: o.recipientPlayerId === null ? null : party(o.recipientPlayerId),
      goodsFrom: places.get(o.goodsFromBuildingId ?? '') ?? null,
      goodsTo: places.get(o.goodsToBuildingId ?? '') ?? null,
      offered: sideOf(own.filter((l) => l.side === 'offer')),
      requested: sideOf(own.filter((l) => l.side === 'request')),
      createdAt: o.createdAt.toISOString(),
      expiresAt: o.expiresAt.toISOString(),
      closedAt: (lapsedAt.get(o.id) ?? o.closedAt)?.toISOString() ?? null,
      closedReason: o.closedReason,
    };
  });
}

/** Open offers to and from the player, all open listings, and the player's last closed ones. */
export async function listTrades(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<Trade[]> {
  const mine = and(
    eq(tradeOffers.worldId, world.id),
    or(eq(tradeOffers.sellerPlayerId, playerId), eq(tradeOffers.recipientPlayerId, playerId)),
  );
  const open = await ctx.db
    .select()
    .from(tradeOffers)
    .where(
      and(
        eq(tradeOffers.worldId, world.id),
        eq(tradeOffers.status, 'open'),
        or(mine, isNull(tradeOffers.recipientPlayerId)),
      ),
    )
    .orderBy(desc(tradeOffers.createdAt));
  const closed = await ctx.db
    .select()
    .from(tradeOffers)
    .where(and(mine, ne(tradeOffers.status, 'open')))
    .orderBy(desc(tradeOffers.closedAt))
    .limit(HISTORY_LENGTH);
  return toTrades(ctx, ctx.db, world.id, [...open, ...closed]);
}
