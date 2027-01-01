import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  assetsMeeting,
  builderCount,
  drawFrom,
  feedHouseholds,
  foodDemand,
  populationOf,
  subtractUnits,
  transferEntries,
  yieldsAny,
  type Household,
  type JournalEntry,
  type Source,
} from '@vanguard/game-engine';
import { remember } from '../world/memory';
import {
  findPlayerAccountId,
  getBalances,
  getBalancesByAccount,
  getSystemAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { suppliesFor } from '../logistics/sources';
import { publishStocks, publishToPlayer } from '../realtime/publish';
import { settleBuildings } from './jobs';
import { writeDownProduction } from './production';
import { reassignBuilders } from './projects';
import { byAge, loadBuildings, statusAt, type BuildingRecord } from './records';

/** The hourly meal of the people in all houses (spec 7.5). */

const capacityOf = (ctx: GameContext, b: BuildingRecord) =>
  ctx.definitions.buildings.get(b.buildingType)?.housing?.capacity;

const isHouse = (ctx: GameContext, b: BuildingRecord, now: number) =>
  capacityOf(ctx, b) !== undefined && statusAt(b, now) === 'active';

/** Feeds the houses of every player in a world, one game hour's worth. */
export async function feedPopulations(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const standing = await loadBuildings(tx, { worldId });
  const owners = new Set(standing.filter((b) => isHouse(ctx, b, now)).map((b) => b.ownerPlayerId));
  for (const playerId of [...owners].sort()) await feedPlayer(ctx, tx, worldId, playerId, now);
}

/**
 * Takes food from the warehouses that supply the house, then from the main
 * inventory, and then from what lies in the player's own farms, so that a
 * player who grows enough need not be there.
 */
async function feedPlayer(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
): Promise<void> {
  const locked = await loadBuildings(tx, { worldId, ownerPlayerId: playerId });
  // Copies, because the number of people in them is about to change.
  const owned = (await settleBuildings(ctx, tx, locked, now)).map((b) => ({ ...b }));
  // The oldest houses eat first.
  const houses = owned.filter((b) => isHouse(ctx, b, now)).sort(byAge);
  const households: Household[] = houses.map((b) => ({
    id: b.id,
    population: b.population,
    capacity: capacityOf(ctx, b) ?? 0,
    damaged: b.damagedAt !== null,
  }));
  const rules = ctx.definitions.config.population;
  if (houses.length === 0 || foodDemand(rules, households) === 0) return;

  const playerAccountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!playerAccountId) throw new Error(`Player ${playerId} owns buildings but has no account`);
  const farms = await openFarms(ctx, tx, worldId, owned, now);
  // Where each house eats from. A place that several share is one object in all of them.
  const larders = new Map<string, Source[]>();
  const places = new Map<string, Source>();
  for (const house of houses) {
    const supplies = await suppliesFor(ctx.definitions, tx, house, now);
    larders.set(
      house.id,
      [...supplies, ...farms].map((s) => places.get(s.accountId) ?? s),
    );
    for (const s of larders.get(house.id) ?? []) places.set(s.accountId, s);
  }
  const sink = await getSystemAccountId(tx, worldId, 'consumption');
  const entries: JournalEntry[] = [];
  const meal = feedHouseholds(rules, households, (house, wanted) => {
    const larder = larders.get(house.id) ?? [];
    const { taken, missing } = drawFrom(ctx.definitions, { [rules.eats]: wanted }, larder);
    for (const [accountId, amounts] of taken) {
      entries.push(...transferEntries(accountId, sink, amounts));
      const source = larder.find((s) => s.accountId === accountId);
      if (source) source.holds = subtractUnits(source.holds, amounts);
    }
    return wanted - (missing[rules.eats] ?? 0);
  });
  const before = builderCountOf(ctx, owned, now);
  const changed: string[] = [];
  for (const house of houses) {
    const population = meal.people.get(house.id) ?? house.population;
    if (population === house.population) continue;
    await remember(
      tx,
      buildings,
      tx.update(buildings).set({ population }).where(eq(buildings.id, house.id)).returning(),
    );
    changed.push(house.id);
    house.population = population; // For the count of builders below.
  }
  if (entries.length > 0) {
    await postTransaction(tx, {
      worldId,
      type: 'CONSUMPTION',
      actorPlayerId: null,
      description: `Food for ${populationOf(owned)} people`,
      gameTime: now,
      entries,
    });
  }

  await publishStocks(tx, playerId, changed);
  if (entries.some((e) => e.accountId === playerAccountId)) {
    const balances = await getBalances(tx, playerAccountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
  }
  const after = builderCountOf(ctx, owned, now);
  if (after !== before) {
    await reassignBuilders(ctx, tx, { worldId, playerId }, now);
    await publishToPlayer(tx, playerId, 'player.notification', {
      message:
        after > before
          ? `Your people now support ${after} builders.`
          : `Your people are leaving: only ${after} builders are left.`,
    });
  }
}

const builderCountOf = (ctx: GameContext, owned: readonly BuildingRecord[], now: number) =>
  builderCount(
    ctx.definitions,
    owned.map((b) => ({
      type: b.buildingType,
      activeFrom: b.constructionCompletesAt.getTime(),
      damagedAt: b.damagedAt?.getTime() ?? null,
      population: b.population,
    })),
    now,
  );

/** What there is to eat in the player's own farms, once all they have made is written down. */
async function openFarms(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  owned: readonly BuildingRecord[],
  now: number,
): Promise<Source[]> {
  const edible = assetsMeeting(ctx.definitions, ctx.definitions.config.population.eats);
  const farms = owned.filter((b) => {
    const definition = ctx.definitions.buildings.get(b.buildingType);
    return (
      statusAt(b, now) === 'active' &&
      !!definition &&
      yieldsAny(ctx.definitions, definition, edible)
    );
  });
  for (const farm of farms) await writeDownProduction(ctx, tx, farm, now, 'Grown for your people');
  const contents = await getBalancesByAccount(
    tx,
    farms.map((b) => b.inventoryAccountId),
  );
  return farms.map(({ inventoryAccountId: accountId }) => ({
    accountId,
    holds: contents.get(accountId) ?? {},
  }));
}
