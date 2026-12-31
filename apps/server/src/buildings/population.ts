import { and, eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  builderCount,
  feedHouseholds,
  foodDemand,
  populationOf,
  producedResource,
  transferEntries,
  type Household,
  type JournalEntry,
} from '@vanguard/game-engine';
import { findPlayerAccountId, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { settleBuildings } from './jobs';
import { reassignBuilders } from './projects';
import {
  loadBuildings,
  loadBuildingStates,
  productionAt,
  statusAt,
  type BuildingRecord,
} from './records';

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
  const standing = await loadBuildings(tx, eq(buildings.worldId, worldId));
  const owners = new Set(standing.filter((b) => isHouse(ctx, b, now)).map((b) => b.ownerPlayerId));
  for (const playerId of [...owners].sort()) await feedPlayer(ctx, tx, worldId, playerId, now);
}

/**
 * Takes food from the central inventory first and then from the stores of the
 * player's own farms, so that a player who grows enough need not be there.
 */
async function feedPlayer(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
): Promise<void> {
  const owned = await loadBuildings(
    tx,
    and(eq(buildings.worldId, worldId), eq(buildings.ownerPlayerId, playerId)),
    { lock: true },
  );
  // The oldest houses eat first.
  const houses = owned
    .filter((b) => isHouse(ctx, b, now))
    .sort(
      (a, z) =>
        a.constructionCompletesAt.getTime() - z.constructionCompletesAt.getTime() ||
        a.id.localeCompare(z.id),
    );
  const households: Household[] = houses.map((b) => ({
    id: b.id,
    population: b.population,
    capacity: capacityOf(ctx, b) ?? 0,
    damaged: b.damagedAt !== null,
  }));
  const rules = ctx.definitions.config.population;
  const wanted = foodDemand(rules, households);
  const [first] = houses;
  if (!first || wanted === 0) return;

  const playerAccountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!playerAccountId) throw new Error(`Player ${playerId} owns buildings but has no account`);
  const sink = await getSystemAccountId(tx, worldId, 'consumption');
  const food = rules.foodResource;
  const central = Math.min(wanted, (await getBalances(tx, playerAccountId))[food] ?? 0);
  const entries: JournalEntry[] = transferEntries(playerAccountId, sink, { [food]: central });
  const fromFarms =
    central < wanted
      ? await eatFromFarms(ctx, tx, {
          worldId,
          owned,
          sink,
          wanted: wanted - central,
          now,
          entries,
        })
      : 0;

  const meal = feedHouseholds(rules, households, central + fromFarms);
  const before = builderCountOf(ctx, owned, now);
  for (const house of houses) {
    const population = meal.people.get(house.id) ?? house.population;
    if (population === house.population) continue;
    await tx.update(buildings).set({ population }).where(eq(buildings.id, house.id));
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

  await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: first.id });
  if (central > 0) {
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

/**
 * Adds the ledger entries for food eaten straight from farm stores, writing down
 * what those farms have grown. Returns how much was found.
 */
async function eatFromFarms(
  ctx: GameContext,
  tx: Transaction,
  input: {
    worldId: string;
    /** All buildings of the player, locked. */
    owned: readonly BuildingRecord[];
    sink: string;
    wanted: number;
    now: number;
    entries: JournalEntry[];
  },
): Promise<number> {
  const { worldId, sink, wanted, now, entries } = input;
  const food = ctx.definitions.config.population.foodResource;
  const farms = await settleBuildings(
    ctx,
    tx,
    input.owned.filter((b) => {
      const definition = ctx.definitions.buildings.get(b.buildingType);
      return (
        statusAt(b, now) === 'active' &&
        !!definition &&
        producedResource(definition, b.deposit) === food
      );
    }),
    now,
  );
  const states = await loadBuildingStates(ctx, tx, worldId, farms);
  const production = await getSystemAccountId(tx, worldId, 'production');

  let found = 0;
  for (const farm of farms) {
    const state = states.get(farm.id);
    if (!state || found >= wanted) continue;
    const grown = productionAt(ctx.definitions, farm, state, now);
    const taken = Math.min(wanted - found, (state.inventory[food] ?? 0) + (grown?.produced ?? 0));
    if (taken === 0) continue;
    if (grown) {
      entries.push(
        ...transferEntries(production, farm.inventoryAccountId, { [food]: grown.produced }),
      );
      await tx
        .update(buildings)
        .set({ lastProductionAt: new Date(grown.lastProductionAt) })
        .where(eq(buildings.id, farm.id));
    }
    entries.push(...transferEntries(farm.inventoryAccountId, sink, { [food]: taken }));
    found += taken;
  }
  return found;
}
