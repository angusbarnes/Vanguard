import { and, count, eq, inArray } from 'drizzle-orm';
import {
  armies,
  assetInstances,
  buildings,
  tradeOfferLines,
  tradeOffers,
  type Transaction,
  type TradeOfferLineRow,
  type TradeOfferRow,
  type WorldRow,
} from '@vanguard/db';
import {
  checkTradeTerms,
  HOUR_MS,
  instanceTransferEntries,
  sendToBuilding,
  standingAt,
  TradeRuleError,
  transferEntries,
  transferRefusal,
  unitTotal,
  type JournalEntry,
  type TradeSide,
} from '@vanguard/game-engine';
import type {
  AssetBalances,
  Trade,
  UnitSource,
  acceptTradeRequestSchema,
  createTradeRequestSchema,
} from '@vanguard/shared';
import type { z } from 'zod';
import { AppError } from '../api/errors';
import { insertArmyRow } from '../armies/units';
import { legColumns } from '../armies/records';
import { createEscrowAccount, findPlayerAccountId, getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld, toArmyState, type Military } from '../battles/military';
import { buildingName } from '../buildings/construction';
import { settleBuildings } from '../buildings/jobs';
import { changeOwner, closeAccounts } from '../buildings/ownership';
import { loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import type { DueEvent } from '../scheduler/handlers';
import { scheduleEvent } from '../scheduler/events';
import { requireGarrison } from '../armies/orders';
import {
  describeLines,
  hasUnitsInEscrow,
  loadLines,
  lockOffer,
  markClosed,
  returnOffer,
} from './escrow';
import { playersWithBank, toTrades } from './views';

/**
 * Direct trade between two players (spec 10). Every command runs under the
 * world lock in one database transaction, so what is offered can never be
 * spent twice and an offer can never be accepted twice.
 */

type CreateTrade = z.output<typeof createTradeRequestSchema>;
type AcceptTrade = z.output<typeof acceptTradeRequestSchema>;
type NewLine = Omit<typeof tradeOfferLines.$inferInsert, 'tradeOfferId'>;

const BANK_NEEDED = 'You need a finished, undamaged bank.';

const notFound = () => new AppError(404, 'TRADE_NOT_FOUND', 'There is no such offer.');

export async function createTrade(
  ctx: GameContext,
  world: WorldRow,
  sellerId: string,
  request: CreateTrade,
): Promise<Trade> {
  const { offer, request: wanted, toPlayerId } = request;
  const limits = ctx.definitions.config.trade;
  const hours = request.hours ?? limits.defaultHours;
  if (hours > limits.maxHours) {
    throw new AppError(400, 'TOO_LONG', `An offer can stay open ${limits.maxHours} hours.`);
  }
  if (toPlayerId === sellerId) {
    throw new AppError(400, 'OWN_OFFER', 'Choose another player.');
  }
  const offeredUnits = mergeSources(offer.units);
  checkTerms(
    ctx,
    {
      goods: offer.goods,
      units: totalUnits(offeredUnits),
      buildings: offer.buildingIds,
      trophies: offer.trophyIds,
    },
    { goods: wanted.goods, units: wanted.units, buildings: wanted.buildingIds, trophies: [] },
  );
  if (offer.buildingIds.some((id) => offeredUnits.has(id))) {
    throw new AppError(
      409,
      'BUILDING_AND_ITS_UNITS',
      'Whatever is inside a building goes with it. Do not list its units as well.',
    );
  }

  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const [open] = await tx
      .select({ n: count() })
      .from(tradeOffers)
      .where(and(eq(tradeOffers.sellerPlayerId, sellerId), eq(tradeOffers.status, 'open')));
    if ((open?.n ?? 0) >= limits.maxOpenOffers) {
      throw new AppError(
        409,
        'TOO_MANY_OFFERS',
        `You can have ${limits.maxOpenOffers} offers open at once.`,
      );
    }
    if (!(await playersWithBank(ctx, tx, world.id, [sellerId])).has(sellerId)) {
      throw new AppError(409, 'NO_BANK', BANK_NEEDED);
    }
    const sellerAccountId = await findPlayerAccountId(tx, world.id, sellerId);
    const recipientAccountId = await findPlayerAccountId(tx, world.id, toPlayerId);
    if (!sellerAccountId || !recipientAccountId) {
      throw new AppError(404, 'PLAYER_NOT_FOUND', 'There is no such player.');
    }

    const escrowAccountId = await createEscrowAccount(tx, world.id);
    const entries: JournalEntry[] = [];
    const lines: NewLine[] = [];

    for (const [assetId, quantity] of Object.entries(offer.goods)) {
      entries.push(...transferEntries(sellerAccountId, escrowAccountId, { [assetId]: quantity }));
      lines.push({ side: 'offer', assetDefinitionId: assetId, quantity });
    }

    const sources = await ownBuildings(ctx, tx, world.id, sellerId, [...offeredUnits.keys()], now);
    for (const source of sources) {
      const units = offeredUnits.get(source.id) ?? {};
      requireHolds(ctx, source, await getBalances(tx, source.inventoryAccountId), units);
      entries.push(...transferEntries(source.inventoryAccountId, escrowAccountId, units));
      for (const [assetId, quantity] of Object.entries(units)) {
        lines.push({ side: 'offer', assetDefinitionId: assetId, quantity, buildingId: source.id });
      }
    }

    const given = await ownBuildings(ctx, tx, world.id, sellerId, offer.buildingIds, now);
    for (const building of given) {
      await requireTransferable(ctx, tx, military, building, now);
      if ((await instanceHolder(tx, building.assetInstanceId)) !== sellerAccountId) {
        throw new AppError(409, 'ALREADY_OFFERED', 'That building is part of another offer.');
      }
      entries.push(
        ...instanceTransferEntries(
          sellerAccountId,
          escrowAccountId,
          building.buildingType,
          building.assetInstanceId,
        ),
      );
      lines.push({
        side: 'offer',
        assetDefinitionId: building.buildingType,
        quantity: 1,
        assetInstanceId: building.assetInstanceId,
        buildingId: building.id,
      });
    }

    for (const trophyId of offer.trophyIds) {
      const [trophy] = await tx
        .select()
        .from(assetInstances)
        .where(eq(assetInstances.id, trophyId));
      if (
        trophy?.accountId !== sellerAccountId ||
        trophy.status !== 'active' ||
        !ctx.definitions.trophies.has(trophy.assetDefinitionId)
      ) {
        throw new AppError(404, 'TROPHY_NOT_FOUND', 'You have no such trophy.');
      }
      entries.push(
        ...instanceTransferEntries(
          sellerAccountId,
          escrowAccountId,
          trophy.assetDefinitionId,
          trophy.id,
        ),
      );
      lines.push({
        side: 'offer',
        assetDefinitionId: trophy.assetDefinitionId,
        quantity: 1,
        assetInstanceId: trophy.id,
      });
    }

    for (const [assetId, quantity] of Object.entries({ ...wanted.goods, ...wanted.units })) {
      lines.push({ side: 'request', assetDefinitionId: assetId, quantity });
    }
    for (const id of wanted.buildingIds) {
      const building = military.state.buildings.get(id);
      if (building?.ownerId !== toPlayerId) {
        throw new AppError(404, 'BUILDING_NOT_FOUND', 'They have no such building.');
      }
      const [record] = await loadBuildings(tx, eq(buildings.id, id));
      if (!record) throw new AppError(404, 'BUILDING_NOT_FOUND', 'They have no such building.');
      lines.push({
        side: 'request',
        assetDefinitionId: record.buildingType,
        quantity: 1,
        assetInstanceId: record.assetInstanceId,
        buildingId: record.id,
      });
    }

    let receiveAtBuildingId: string | null = null;
    if (unitTotal(wanted.units) > 0) {
      const garrison = ownGarrison(ctx, military, sellerId, request.receiveAt);
      if (offer.buildingIds.includes(garrison)) {
        throw new AppError(
          409,
          'NO_DESTINATION',
          'Choose a garrison that you are not giving away.',
        );
      }
      receiveAtBuildingId = garrison;
    }

    const expiresAt = now + hours * HOUR_MS;
    const [created] = await tx
      .insert(tradeOffers)
      .values({
        worldId: world.id,
        sellerPlayerId: sellerId,
        recipientPlayerId: toPlayerId,
        escrowAccountId,
        receiveAtBuildingId,
        createdAt: new Date(now),
        expiresAt: new Date(expiresAt),
      })
      .returning();
    if (!created) throw new Error('Trade offer insert returned no row');
    await tx.insert(tradeOfferLines).values(lines.map((l) => ({ ...l, tradeOfferId: created.id })));
    await postTransaction(tx, {
      worldId: world.id,
      type: 'TRADE_OFFER',
      actorPlayerId: sellerId,
      reference: { type: 'trade_offer', id: created.id },
      description: `Put up for trade: ${describeLines(
        ctx,
        (await loadLines(tx, created.id)).filter((l) => l.side === 'offer'),
      )}`,
      gameTime: now,
      entries,
    });
    await scheduleEvent(tx, {
      worldId: world.id,
      type: 'TRADE_EXPIRY',
      entityType: 'trade_offer',
      entityId: created.id,
      dueGameTime: expiresAt,
    });

    const [trade] = await toTrades(ctx, tx, world.id, [created]);
    if (!trade) throw new Error('New trade offer could not be read back');
    await announceAssets(tx, sellerId, sellerAccountId);
    for (const source of sources) await announceBuilding(tx, sellerId, source.id);
    for (const playerId of [sellerId, toPlayerId]) {
      await publishToPlayer(tx, playerId, 'player.trade.changed', { tradeId: created.id });
    }
    await publishToPlayer(tx, toPlayerId, 'player.notification', {
      message: `${trade.seller.name} has sent you a trade offer.`,
    });
    return trade;
  });
}

export async function acceptTrade(
  ctx: GameContext,
  world: WorldRow,
  buyerId: string,
  offerId: string,
  request: AcceptTrade,
): Promise<Trade> {
  const unitsFrom = mergeSources(request.unitsFrom);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const offer = await lockOffer(tx, world.id, offerId);
    if (offer?.recipientPlayerId !== buyerId) throw notFound();
    requireOpen(offer);
    if (offer.expiresAt.getTime() <= now) {
      throw new AppError(409, 'TRADE_EXPIRED', 'This offer has expired.');
    }
    const sellerId = offer.sellerPlayerId;
    const banks = await playersWithBank(ctx, tx, world.id, [buyerId, sellerId]);
    if (!banks.has(buyerId)) throw new AppError(409, 'NO_BANK', BANK_NEEDED);
    if (!banks.has(sellerId)) {
      throw new AppError(409, 'NO_BANK', 'Their bank is not working at the moment.');
    }
    const sellerAccountId = await findPlayerAccountId(tx, world.id, sellerId);
    const buyerAccountId = await findPlayerAccountId(tx, world.id, buyerId);
    if (!sellerAccountId || !buyerAccountId) throw new Error(`Offer ${offer.id} lacks accounts`);

    const lines = await loadLines(tx, offer.id);
    const offered = lines.filter((l) => l.side === 'offer');
    const requested = lines.filter((l) => l.side === 'request');
    const isUnit = (l: TradeOfferLineRow) => ctx.definitions.units.has(l.assetDefinitionId);
    const isBuilding = (l: TradeOfferLineRow) => ctx.definitions.buildings.has(l.assetDefinitionId);
    const requestedUnits = Object.fromEntries(
      requested.filter(isUnit).map((l) => [l.assetDefinitionId, l.quantity]),
    );
    requireSameUnits(requestedUnits, totalUnits(unitsFrom));

    // The buildings that change hands, both ways.
    const takenBack = await ownBuildings(
      ctx,
      tx,
      world.id,
      buyerId,
      requested.filter(isBuilding).map((l) => l.buildingId!),
      now,
    );
    const given = await ownBuildings(
      ctx,
      tx,
      world.id,
      sellerId,
      offered.filter(isBuilding).map((l) => l.buildingId!),
      now,
    );
    const handOvers: { building: BuildingRecord; to: string }[] = [];
    for (const [list, to] of [
      [given, buyerId],
      [takenBack, sellerId],
    ] as const) {
      for (const building of list) {
        await requireTransferable(ctx, tx, military, building, now);
        handOvers.push({ building: await closeAccounts(ctx, tx, building, now), to });
      }
    }

    const entries: JournalEntry[] = [];
    // What the buyer pays.
    for (const l of requested) {
      if (isBuilding(l)) {
        if ((await instanceHolder(tx, l.assetInstanceId!)) !== buyerAccountId) {
          throw new AppError(409, 'ALREADY_OFFERED', 'That building is part of an offer of yours.');
        }
        entries.push(
          ...instanceTransferEntries(
            buyerAccountId,
            sellerAccountId,
            l.assetDefinitionId,
            l.assetInstanceId!,
          ),
        );
      } else if (!isUnit(l)) {
        entries.push(
          ...transferEntries(buyerAccountId, sellerAccountId, {
            [l.assetDefinitionId]: l.quantity,
          }),
        );
      }
    }
    // What the buyer gets, apart from units.
    for (const l of offered) {
      if (l.assetInstanceId) {
        entries.push(
          ...instanceTransferEntries(
            offer.escrowAccountId,
            buyerAccountId,
            l.assetDefinitionId,
            l.assetInstanceId,
          ),
        );
      } else if (!isUnit(l)) {
        entries.push(
          ...transferEntries(offer.escrowAccountId, buyerAccountId, {
            [l.assetDefinitionId]: l.quantity,
          }),
        );
      }
    }

    // Units march from where they are to the garrison of their new owner.
    const deliveries: Delivery[] = [];
    const offeredUnits = offered.filter(isUnit);
    if (offeredUnits.length > 0) {
      const to = ownGarrison(ctx, military, buyerId, request.receiveAt);
      if (takenBack.some((b) => b.id === to)) {
        throw new AppError(409, 'NO_DESTINATION', 'Choose a garrison that you keep.');
      }
      for (const sourceId of new Set(offeredUnits.map((l) => l.buildingId!))) {
        deliveries.push({
          owner: buyerId,
          partner: sellerId,
          fromBuildingId: sourceId,
          fromAccountId: offer.escrowAccountId,
          toBuildingId: to,
          units: Object.fromEntries(
            offeredUnits
              .filter((l) => l.buildingId === sourceId)
              .map((l) => [l.assetDefinitionId, l.quantity]),
          ),
        });
      }
    }
    if (unitTotal(requestedUnits) > 0) {
      const to = ownGarrison(ctx, military, sellerId, offer.receiveAtBuildingId ?? undefined);
      const sources = await ownBuildings(ctx, tx, world.id, buyerId, [...unitsFrom.keys()], now);
      for (const source of sources) {
        const units = unitsFrom.get(source.id)!;
        requireHolds(ctx, source, await getBalances(tx, source.inventoryAccountId), units);
        deliveries.push({
          owner: sellerId,
          partner: buyerId,
          fromBuildingId: source.id,
          fromAccountId: source.inventoryAccountId,
          toBuildingId: to,
          units,
        });
      }
    }
    for (const delivery of deliveries) {
      entries.push(...(await formDelivery(ctx, tx, military, delivery)));
    }

    await postTransaction(tx, {
      worldId: world.id,
      type: 'TRADE_ACCEPT',
      actorPlayerId: buyerId,
      reference: { type: 'trade_offer', id: offer.id },
      description: `Traded ${describeLines(ctx, offered)} for ${describeLines(ctx, requested)}`,
      gameTime: now,
      entries,
    });
    await markClosed(tx, offer, 'accepted', now);
    for (const { building, to } of handOvers) await changeOwner(ctx, tx, building, to, now);

    await announceAssets(tx, sellerId, sellerAccountId);
    await announceAssets(tx, buyerId, buyerAccountId);
    for (const d of deliveries) await announceBuilding(tx, d.partner, d.fromBuildingId);
    const [trade] = await toTrades(ctx, tx, world.id, [
      { ...offer, status: 'accepted', closedAt: new Date(now) },
    ]);
    if (!trade) throw new Error('Accepted trade could not be read back');
    await publishToPlayer(tx, sellerId, 'player.notification', {
      message: `${trade.recipient.name} accepted your trade offer.`,
    });
    return trade;
  });
}

/** The seller takes an offer back, or the recipient turns it down. */
export async function closeTrade(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  offerId: string,
  how: 'cancelled' | 'declined',
): Promise<Trade> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const offer = await lockOffer(tx, world.id, offerId);
    const who = how === 'cancelled' ? offer?.sellerPlayerId : offer?.recipientPlayerId;
    if (!offer || who !== playerId) throw notFound();
    requireOpen(offer);
    await returnOffer(ctx, tx, offer, how, now);
    const [trade] = await toTrades(ctx, tx, world.id, [
      { ...offer, status: how, closedAt: new Date(now) },
    ]);
    if (!trade) throw new Error('Closed trade could not be read back');
    if (how === 'declined') {
      await publishToPlayer(tx, offer.sellerPlayerId, 'player.notification', {
        message: `${trade.recipient.name} declined your trade offer.`,
      });
    }
    return trade;
  });
}

/** Handler for TRADE_EXPIRY. */
export async function expireTrade(
  ctx: GameContext,
  tx: Transaction,
  event: DueEvent,
): Promise<void> {
  const offer = await lockOffer(tx, event.worldId, event.entityId);
  if (!offer || offer.status !== 'open' || offer.expiresAt.getTime() > event.dueGameTime) return;
  await returnOffer(ctx, tx, offer, 'expired', offer.expiresAt.getTime());
  await publishToPlayer(tx, offer.sellerPlayerId, 'player.notification', {
    message: 'A trade offer of yours expired. You have everything back.',
  });
}

function requireOpen(offer: TradeOfferRow): void {
  if (offer.status !== 'open') {
    throw new AppError(409, 'TRADE_CLOSED', `This offer is ${offer.status} already.`);
  }
}

function checkTerms(ctx: GameContext, offered: TradeSide, requested: TradeSide): void {
  try {
    checkTradeTerms(ctx.definitions, offered, requested);
  } catch (error) {
    if (error instanceof TradeRuleError) throw new AppError(400, error.code, error.message);
    throw error;
  }
}

/** Units per source building, with repeated buildings added up. */
function mergeSources(sources: readonly UnitSource[]): Map<string, Record<string, number>> {
  const merged = new Map<string, Record<string, number>>();
  for (const { buildingId, units } of sources) {
    if (Object.keys(units).length === 0) continue;
    const total = merged.get(buildingId) ?? {};
    for (const [id, n] of Object.entries(units)) total[id] = (total[id] ?? 0) + n;
    merged.set(buildingId, total);
  }
  return merged;
}

function totalUnits(sources: Map<string, Record<string, number>>): Record<string, number> {
  const total: Record<string, number> = {};
  for (const units of sources.values()) {
    for (const [id, n] of Object.entries(units)) total[id] = (total[id] ?? 0) + n;
  }
  return total;
}

function requireSameUnits(asked: AssetBalances, chosen: AssetBalances): void {
  const ids = new Set([...Object.keys(asked), ...Object.keys(chosen)]);
  if ([...ids].some((id) => (asked[id] ?? 0) !== (chosen[id] ?? 0))) {
    throw new AppError(409, 'WRONG_UNITS', 'Choose exactly the units that are asked for.');
  }
}

/** Buildings of a player, locked, with whatever is due in them done. */
async function ownBuildings(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  ids: readonly string[],
  now: number,
): Promise<BuildingRecord[]> {
  if (ids.length === 0) return [];
  const found = await loadBuildings(
    tx,
    and(
      eq(buildings.worldId, worldId),
      eq(buildings.ownerPlayerId, playerId),
      inArray(buildings.id, [...ids]),
    ),
    { lock: true },
  );
  if (found.length !== new Set(ids).size) {
    throw new AppError(404, 'BUILDING_NOT_FOUND', 'One of the buildings is no longer there.');
  }
  // Soldiers whose training is due can be traded at once.
  return settleBuildings(ctx, tx, found, now);
}

function requireHolds(
  ctx: GameContext,
  building: BuildingRecord,
  inventory: AssetBalances,
  units: AssetBalances,
): void {
  for (const [id, n] of Object.entries(units)) {
    if ((inventory[id] ?? 0) < n) {
      throw new AppError(
        409,
        'INSUFFICIENT_UNITS',
        `The ${buildingName(ctx, building).toLowerCase()} at (${building.tileX}, ${building.tileY}) does not hold that many.`,
      );
    }
  }
}

/** Refuses to move a building that is busy. */
async function requireTransferable(
  ctx: GameContext,
  tx: Transaction,
  { state }: Military,
  building: BuildingRecord,
  now: number,
): Promise<void> {
  const underAttack = [...state.armies.values()].some(
    (army) =>
      (army.target?.order === 'attack' && army.target.buildingId === building.id) ||
      (army.bombard?.kind === 'building' && army.bombard.id === building.id),
  );
  const refusal = transferRefusal({
    finished: statusAt(building, now) === 'active',
    repairing: building.repairCompletesAt !== null,
    underAttack,
    unitsInEscrow: await hasUnitsInEscrow(ctx, tx, building.id),
  });
  if (refusal) {
    const name = `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`;
    throw new AppError(409, refusal.code, `${name} cannot change hands: ${refusal.message}`);
  }
}

async function instanceHolder(tx: Transaction, instanceId: string): Promise<string | undefined> {
  const [row] = await tx
    .select({ accountId: assetInstances.accountId })
    .from(assetInstances)
    .where(eq(assetInstances.id, instanceId));
  return row?.accountId;
}

/** A finished garrison of the player, to which units can march. */
function ownGarrison(
  ctx: GameContext,
  { state, now }: Military,
  playerId: string,
  buildingId: string | undefined,
): string {
  const building = buildingId ? state.buildings.get(buildingId) : undefined;
  if (building?.ownerId !== playerId) {
    throw new AppError(409, 'NO_DESTINATION', 'A garrison for the units to march to is needed.');
  }
  requireGarrison(ctx, building, now);
  return building.id;
}

interface Delivery {
  owner: string;
  /** Who gives the units away. */
  partner: string;
  fromBuildingId: string;
  /** The escrow account, or the inventory of the building. */
  fromAccountId: string;
  toBuildingId: string;
  units: Record<string, number>;
}

/**
 * Turns units that change owner into an army of the new one, on its way from
 * the building they are in to their new garrison. The other party of the trade
 * leaves it alone on the way, or the two sides of an exchange would fight where
 * their columns cross; everyone else may attack it. Returns the ledger entries
 * that move the units.
 */
async function formDelivery(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  { owner, partner, fromBuildingId, fromAccountId, toBuildingId, units }: Delivery,
): Promise<JournalEntry[]> {
  const { state, simulation, worldId, now } = military;
  const { maxPerPlayer } = ctx.definitions.config.army;
  const [held] = await tx
    .select({ n: count() })
    .from(armies)
    .where(
      and(
        eq(armies.worldId, worldId),
        eq(armies.ownerPlayerId, owner),
        eq(armies.status, 'active'),
      ),
    );
  // Armies formed earlier by this same trade count already.
  if ((held?.n ?? 0) >= maxPerPlayer) {
    throw new AppError(
      409,
      'ARMY_LIMIT_REACHED',
      'The units cannot march: their new owner has as many armies as is possible.',
    );
  }
  const source = state.buildings.get(fromBuildingId);
  if (!source) throw new Error(`Building ${fromBuildingId} is not standing`);

  const record = await insertArmyRow(tx, military, unitTotal(units), {
    ownerPlayerId: owner,
    ...legColumns(standingAt(source.position, now)),
  });
  const army = toArmyState({
    army: record,
    units: { ...units },
    supplies: { ammunition: 0, fuel: 0, shells: 0 },
  });
  state.armies.set(army.id, army);
  state.changedArmies.add(army.id);
  sendToBuilding(simulation, state, army, { buildingId: toBuildingId, order: 'station' }, now);
  army.safeConduct = partner;
  return transferEntries(fromAccountId, record.inventoryAccountId, units);
}

const announceAssets = async (tx: Transaction, playerId: string, accountId: string) =>
  publishToPlayer(tx, playerId, 'player.assets.changed', {
    balances: await getBalances(tx, accountId),
  });

const announceBuilding = (tx: Transaction, playerId: string, buildingId: string) =>
  publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
