import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  armies,
  battleParticipants,
  battleRounds,
  battles,
  buildings,
  worldTiles,
  type BattleParticipantRow,
  type BattleRow,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import {
  addUnits,
  advanceMilitary,
  nextMilitaryMoment,
  splitContents,
  subtractUnits,
  SUPPLY_RESOURCES,
  tileCentre,
  transferEntries,
  unitTotal,
  type ArmyState,
  type BattleState,
  type BuildingState,
  type JournalEntry,
  type MilitaryOccurrence,
  type MilitaryState,
  type Recovery,
  type SimulationContext,
  type Supplies,
} from '@vanguard/game-engine';
import { memoryOf, remember } from '../world/memory';
import {
  findPlayerAccountId,
  getBalances,
  getBalancesByAccount,
  getSystemAccountId,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import {
  foreignArmyName,
  legColumns,
  legOf,
  loadArmies,
  suppliesIn,
  targetOf,
  toArmy,
  withHoldings,
  type ArmyRecord,
  type Holdings,
} from '../armies/records';
import { buildingName } from '../buildings/construction';
import { finishRepairs, nextRepairEnd } from '../buildings/damage';
import { byId, loadBuildings, loadCurrentJobs, suppliedTime } from '../buildings/records';
import type { GameContext } from '../context';
import {
  loadConvoys,
  loadConvoyStates,
  recordConvoy,
  storeConvoys,
  type ConvoyRecord,
} from '../logistics/convoy-records';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { knownCompletions, loadResearch } from '../research/service';
import { recordFire } from './fire';
import { newBattleSeed } from './seeds';
import { insertGuards, recordAtBuilding } from './sieges';
import { awardTrophies } from './trophies';

/**
 * Connects the military simulation in the game engine to the database: loads
 * the world for it, lets it run up to a moment, and stores what happened.
 * `world/commands.ts` decides when.
 */

export interface Military {
  /** Game time, ms. */
  now: number;
  worldId: string;
  simulation: SimulationContext;
  state: MilitaryState;
  /** What the simulation does not need to know: names, numbers and accounts. */
  records: Map<string, ArmyRecord>;
  convoyRecords: Map<string, ConvoyRecord>;
  /**
   * The supplies as the ledger has them. The simulation moves them about in its
   * state; what differs is posted after each run.
   */
  posted: {
    armies: Map<string, Supplies>;
    stores: Map<string, Supplies>;
    /** By building, with the account of each. */
    depots: Map<string, { accountId: string; ownerId: string; supplies: Supplies }>;
  };
  /** The central inventory of each player whose armies can load from it. */
  storeAccounts: Map<string, string>;
}

export async function loadMilitary(
  ctx: GameContext,
  tx: DbExecutor,
  worldId: string,
  now: number,
): Promise<Military> {
  const loaded = await withHoldings(ctx.definitions, tx, await loadArmies(tx, { worldId }));
  const memory = memoryOf(tx);
  // Those still going on, and those whose victors still stand side by side.
  const victories = new Set(loaded.map(({ army }) => army.victoryBattleId));
  const battleRows = memory.battles
    .by('world', worldId)
    .filter((b) => b.status === 'active' || victories.has(b.id))
    .sort(byId);
  const standing = await loadStandingBuildings(ctx, tx, worldId);
  // Whoever owns a building may have an army at any moment, when its units come out.
  const owners = [
    ...new Set([
      ...loaded.map(({ army }) => army.ownerPlayerId),
      ...[...standing.values()].map((b) => b.ownerId),
    ]),
  ];
  const research = await loadResearch(ctx.definitions, tx, worldId, owners);
  const convoyRecords = await loadConvoys(tx, { worldId });
  return {
    now,
    worldId,
    simulation: {
      registry: ctx.definitions,
      newId: randomUUID,
      newSeed: newBattleSeed,
      terrainAt: await terrainOf(tx, worldId),
    },
    state: {
      armies: new Map(loaded.map((holding) => [holding.army.id, toArmyState(holding)])),
      battles: new Map(
        battleRows.map((b) => [b.id, toBattleState(b, memory.participants.by('battle', b.id))]),
      ),
      buildings: standing,
      now: memory.worlds.get(worldId)?.militaryUpdatedAt?.getTime() ?? 0,
      research: new Map(owners.map((id) => [id, knownCompletions(research.get(id))])),
      stores: new Map(),
      depots: new Map(),
      convoys: await loadConvoyStates(tx, convoyRecords),
      changedArmies: new Set(),
      changedBattles: new Set(),
      changedConvoys: new Set(),
      changedBuildings: new Set(),
    },
    records: new Map(loaded.map(({ army }) => [army.id, army])),
    convoyRecords: new Map(convoyRecords.map((c) => [c.id, c])),
    posted: {
      armies: new Map(loaded.map(({ army, supplies }) => [army.id, supplies])),
      stores: new Map(),
      depots: new Map(),
    },
    storeAccounts: new Map(),
  };
}

/** Terrain never changes while the game runs, so it is read once for each world. */
const terrainByWorld = new Map<string, Map<string, string>>();

async function terrainOf(tx: DbExecutor, worldId: string): Promise<SimulationContext['terrainAt']> {
  let terrain = terrainByWorld.get(worldId);
  if (!terrain) {
    const tiles = await tx
      .select({ x: worldTiles.x, y: worldTiles.y, terrainId: worldTiles.terrainId })
      .from(worldTiles)
      .where(eq(worldTiles.worldId, worldId));
    terrain = new Map(tiles.map((t) => [`${t.x},${t.y}`, t.terrainId]));
    terrainByWorld.set(worldId, terrain);
  }
  return (x, y) => terrain.get(`${x},${y}`);
}

const NO_SUPPLIES: Supplies = { ammunition: 0, fuel: 0, shells: 0 };

/**
 * Reads what is in the players' inventories now. A command may have spent some
 * since the last run, and the simulation may have moved some that is not posted.
 */
async function loadStores(tx: Transaction, military: Military): Promise<void> {
  const { state, worldId, posted, storeAccounts } = military;
  const owners = new Set([
    ...[...state.armies.values()].map((a) => a.ownerId),
    ...[...state.buildings.values()].map((b) => b.ownerId),
  ]);
  for (const playerId of owners) {
    if (storeAccounts.has(playerId)) continue;
    const accountId = await findPlayerAccountId(tx, worldId, playerId);
    if (accountId) storeAccounts.set(playerId, accountId);
  }
  const balances = await getBalancesByAccount(tx, [...storeAccounts.values()]);
  for (const [playerId, accountId] of storeAccounts) {
    const held = suppliesIn(balances.get(accountId) ?? {});
    const before = posted.stores.get(playerId);
    const now = state.stores.get(playerId);
    const store = { ...held };
    if (before && now) {
      for (const r of SUPPLY_RESOURCES) store[r] = Math.max(0, held[r] + now[r] - before[r]);
    }
    state.stores.set(playerId, store);
    posted.stores.set(playerId, held);
  }
}

/** Reads what there is in the warehouses that supply what is around them (spec 8.9). */
async function loadDepots(tx: Transaction, { state, worldId, posted }: Military): Promise<void> {
  state.depots.clear();
  posted.depots.clear();
  const open = memoryOf(tx)
    .buildings.by('world', worldId)
    .filter((b) => b.autoSupply && b.status !== 'destroyed')
    .sort(byId)
    .map((b) => ({ id: b.id, ownerId: b.ownerPlayerId, accountId: b.inventoryAccountId }));
  const balances = await getBalancesByAccount(
    tx,
    open.map((b) => b.accountId),
  );
  for (const { id, ownerId, accountId } of open) {
    const supplies = suppliesIn(balances.get(accountId) ?? {});
    state.depots.set(id, { ...supplies });
    posted.depots.set(id, { accountId, ownerId, supplies });
  }
}

/**
 * Puts the loading, use and capture of supplies since the last time into the
 * ledger. This comes before everything else that happened: where supplies were
 * taken from, there may be nothing any more.
 */
async function postSupplies(tx: Transaction, military: Military): Promise<void> {
  const { state, worldId, posted, storeAccounts } = military;
  const entries: JournalEntry[] = [];
  const net = { ...NO_SUPPLIES };
  const change = (accountId: string, before: Supplies, after: Supplies) => {
    for (const r of SUPPLY_RESOURCES) {
      const delta = after[r] - before[r];
      if (delta === 0) continue;
      entries.push({ accountId, assetId: r, delta });
      net[r] += delta;
    }
  };
  for (const id of new Set([...posted.armies.keys(), ...state.armies.keys()])) {
    const before = posted.armies.get(id) ?? NO_SUPPLIES;
    const after = state.armies.get(id)?.supplies ?? NO_SUPPLIES;
    change(recordOf(military, id).inventoryAccountId, before, after);
    posted.armies.set(id, { ...after });
  }
  const drawn: [playerId: string, accountId: string][] = [];
  for (const [playerId, accountId] of storeAccounts) {
    const before = posted.stores.get(playerId) ?? NO_SUPPLIES;
    const after = state.stores.get(playerId) ?? NO_SUPPLIES;
    if (SUPPLY_RESOURCES.some((r) => before[r] !== after[r])) drawn.push([playerId, accountId]);
    change(accountId, before, after);
    posted.stores.set(playerId, { ...after });
  }
  for (const [id, depot] of posted.depots) {
    const after = state.depots.get(id) ?? depot.supplies;
    if (SUPPLY_RESOURCES.every((r) => depot.supplies[r] === after[r])) continue;
    change(depot.accountId, depot.supplies, after);
    depot.supplies = { ...after };
    await publishToPlayer(tx, depot.ownerId, 'player.building.changed', { buildingId: id });
  }
  if (entries.length === 0) return;
  // What is left over has been shot off, burnt, or lost with an army.
  const sink = await getSystemAccountId(tx, worldId, 'battle');
  for (const r of SUPPLY_RESOURCES) {
    if (net[r] !== 0) entries.push({ accountId: sink, assetId: r, delta: -net[r] });
  }
  await postTransaction(tx, {
    worldId,
    type: 'SUPPLY',
    actorPlayerId: null,
    reference: { type: 'world', id: worldId },
    description: 'Armies loaded and used supplies',
    gameTime: state.now,
    entries,
  });
  for (const [playerId, accountId] of drawn) {
    const balances = await getBalances(tx, accountId);
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
  }
}

/** Buildings as the simulation sees them, with the units that are inside or being trained. */
export async function loadStandingBuildings(
  ctx: GameContext,
  tx: DbExecutor,
  worldId: string,
): Promise<Map<string, BuildingState>> {
  const records = await loadBuildings(tx, { worldId });
  const contents = await getBalancesByAccount(
    tx,
    records.map((b) => b.inventoryAccountId),
  );
  const jobs = await loadCurrentJobs(
    tx,
    records.map((b) => b.id),
  );
  const unitsIn = (amounts: Readonly<Record<string, number>>) =>
    splitContents(ctx.definitions, amounts).units;
  return new Map(
    records.map((b) => {
      const job = jobs.get(b.id);
      return [
        b.id,
        {
          id: b.id,
          ownerId: b.ownerPlayerId,
          type: b.buildingType,
          position: tileCentre({ x: b.tileX, y: b.tileY }),
          activeFrom: b.constructionCompletesAt.getTime(),
          health: b.health,
          damagedAt: b.damagedAt?.getTime() ?? null,
          units: unitsIn(contents.get(b.inventoryAccountId) ?? {}),
          training: job
            ? { completesAt: job.completesAt.getTime(), units: unitsIn(job.outputs) }
            : null,
          defensive: b.defensive,
          nextFireAt: b.nextFireAt?.getTime() ?? null,
          supplied: suppliedTime(b),
        },
      ];
    }),
  );
}

/**
 * Repairs change what armies find at a building. So the simulation runs up to
 * the end of each one that is due, and then goes on with the building whole.
 */
export async function catchUpWithRepairs(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
): Promise<void> {
  const { worldId, now } = military;
  for (;;) {
    const due = await nextRepairEnd(tx, worldId);
    if (due === null || due > now) break;
    await catchUp(ctx, tx, military, due);
    await finishRepairs(ctx, tx, worldId, due);
    military.state.buildings = await loadStandingBuildings(ctx, tx, worldId);
  }
  await catchUp(ctx, tx, military, now);
}

/** When something happens next that armies or convoys have a part in (game time, ms). */
export function nextMoment({ simulation, state }: Military): number | null {
  const moments = [...state.convoys.values()].map((c) => c.leg.arrivalAt);
  const next = nextMilitaryMoment(simulation, state);
  if (next !== null) moments.push(next);
  return moments.length === 0 ? null : Math.min(...moments);
}

/**
 * Lets the simulation run up to a moment. It stops whenever a convoy is due, so
 * that what has arrived is there for whatever happens after that.
 */
export async function catchUp(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  until: number,
): Promise<void> {
  const { state } = military;
  for (;;) {
    const arrivals = [...state.convoys.values()].map((c) => c.leg.arrivalAt);
    const next = Math.max(state.now, Math.min(...arrivals));
    if (next >= until) break;
    await runUntil(ctx, tx, military, next);
  }
  await runUntil(ctx, tx, military, until);
}

/** One run of the simulation, after which everything that changed is stored. */
async function runUntil(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  until: number,
): Promise<void> {
  const { state, simulation } = military;
  await loadStores(tx, military);
  await loadDepots(tx, military);
  const log = advanceMilitary(simulation, state, until);
  // New armies first: battles refer to them.
  for (const occurrence of log) {
    if (occurrence.type === 'guards_deployed') await insertGuards(tx, military, occurrence);
  }
  await storeBattles(tx, military);
  await postSupplies(tx, military);
  for (const occurrence of log) {
    switch (occurrence.type) {
      case 'building_fired':
      case 'army_shelled':
      case 'bombardment_ended':
        await recordFire(ctx, tx, military, occurrence);
        break;
      case 'convoy_arrived':
      case 'convoy_redirected':
      case 'convoy_raided':
      case 'convoy_tolled':
        await recordConvoy(ctx, tx, military, occurrence);
        break;
      default:
        if ('buildingId' in occurrence) await recordAtBuilding(ctx, tx, military, occurrence);
        else await record(ctx, tx, military, occurrence);
    }
  }
  await storeArmies(tx, military);
  await storeGuns(tx, military);
  await storeConvoys(tx, military);
  state.changedArmies.clear();
  state.changedConvoys.clear();
  state.changedBattles.clear();
  state.changedBuildings.clear();
}

async function storeGuns(tx: Transaction, { state }: Military): Promise<void> {
  for (const id of state.changedBuildings) {
    const building = state.buildings.get(id);
    if (!building) continue;
    await remember(
      tx,
      buildings,
      tx
        .update(buildings)
        .set({ nextFireAt: toDate(building.nextFireAt) })
        .where(eq(buildings.id, id))
        .returning(),
    );
  }
}

async function storeBattles(tx: Transaction, { state, worldId }: Military): Promise<void> {
  for (const id of state.changedBattles) {
    const battle = state.battles.get(id);
    if (!battle) continue;
    const row = {
      status: battle.completedAt === null ? ('active' as const) : ('completed' as const),
      completedAt: toDate(battle.completedAt),
      nextRoundAt: toDate(battle.nextRoundAt),
      round: battle.round,
      winner: battle.winner,
    };
    await remember(
      tx,
      battles,
      tx
        .insert(battles)
        .values({
          id,
          worldId,
          name: battle.name,
          seed: battle.seed,
          locationX: battle.location.x,
          locationY: battle.location.y,
          startedAt: new Date(battle.startedAt),
          ...row,
        })
        .onConflictDoUpdate({ target: battles.id, set: row })
        .returning(),
    );
    for (const p of battle.participants) {
      const participant = {
        status: p.status,
        joinedAt: new Date(p.joinedAt),
        leftAt: toDate(p.leftAt),
        initialUnits: p.initialUnits,
        losses: p.losses,
        dugIn: p.dugIn,
      };
      await remember(
        tx,
        battleParticipants,
        tx
          .insert(battleParticipants)
          .values({
            battleId: id,
            armyId: p.armyId,
            ownerPlayerId: p.ownerId,
            side: p.side,
            ...participant,
          })
          .onConflictDoUpdate({
            target: [battleParticipants.battleId, battleParticipants.armyId],
            set: participant,
          })
          .returning(),
      );
    }
    await publishToWorld(tx, worldId, 'world.battle.changed', { battleId: id });
  }
}

async function storeArmies(tx: Transaction, military: Military): Promise<void> {
  const { state, worldId } = military;
  for (const id of state.changedArmies) {
    const army = state.armies.get(id);
    const record = recordOf(military, id);
    if (!army) {
      await remember(
        tx,
        armies,
        tx
          .update(armies)
          .set({ ...NO_ORDERS, status: 'disbanded' })
          .where(eq(armies.id, id))
          .returning(),
      );
      await publishToWorld(tx, worldId, 'world.army.removed', { armyId: id });
      continue;
    }
    const columns = {
      ...legColumns(army.leg),
      battleId: army.battleId,
      engageableFrom: new Date(army.engageableFrom),
      pursuitTargetArmyId: army.pursuing,
      joinBattleId: army.joining?.battleId ?? null,
      joinSide: army.joining?.side ?? null,
      victoryBattleId: army.victoryBattleId,
      targetBuildingId: army.target?.buildingId ?? null,
      targetOrder: army.target?.order ?? null,
      nextStrikeAt: toDate(army.nextStrikeAt),
      stance: army.stance,
      wounds: army.wounds,
      woundedAt: new Date(army.woundedAt),
      bombard: army.bombard,
      nextBombardAt: toDate(army.nextBombardAt),
      safeConductPlayerId: army.safeConduct,
      targetConvoyId: army.convoy,
      raiding: army.raiding,
    };
    await remember(tx, armies, tx.update(armies).set(columns).where(eq(armies.id, id)).returning());
    Object.assign(record, columns);
    const holdings = { units: army.units, supplies: army.supplies };
    await publishToWorld(tx, worldId, 'world.army.changed', toArmy(record, holdings, null));
  }
}

const NO_ORDERS = {
  battleId: null,
  pursuitTargetArmyId: null,
  joinBattleId: null,
  joinSide: null,
  victoryBattleId: null,
  targetBuildingId: null,
  targetOrder: null,
  nextStrikeAt: null,
  wounds: {},
  bombard: null,
  nextBombardAt: null,
  safeConductPlayerId: null,
  targetConvoyId: null,
};

type BattleOccurrence = Extract<MilitaryOccurrence, { battleId: string }>;

/** Writes the ledger, the history and the notifications for one occurrence of a battle. */
async function record(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  event: BattleOccurrence,
): Promise<void> {
  const battle = military.state.battles.get(event.battleId);
  if (!battle) throw new Error(`Battle ${event.battleId} is not loaded`);
  const coordinates = `(${Math.floor(battle.location.x)}, ${Math.floor(battle.location.y)})`;
  const place = `${battle.name} ${coordinates}`;
  const army = (id: string) => recordOf(military, id);
  const notify = (playerId: string, message: string) =>
    publishToPlayer(tx, playerId, 'player.notification', { message });

  switch (event.type) {
    case 'battle_started': {
      const [a, b] = event.armyIds.map(army) as [ArmyRecord, ArmyRecord];
      await notify(a.ownerPlayerId, `${a.name} is fighting ${foreignArmyName(b)}: ${place}.`);
      await notify(b.ownerPlayerId, `${b.name} is fighting ${foreignArmyName(a)}: ${place}.`);
      return;
    }
    case 'army_joined': {
      const newcomer = army(event.armyId);
      for (const playerId of playersIn(battle)) {
        const own = playerId === newcomer.ownerPlayerId;
        const name = own ? newcomer.name : foreignArmyName(newcomer);
        await notify(playerId, `${name} joined the fight: ${place}.`);
      }
      return;
    }
    case 'round_fought':
      await postLosses(
        ctx,
        tx,
        military,
        event.losses,
        event.recovered,
        event,
        `Round ${event.round} of ${place}`,
      );
      await tx.insert(battleRounds).values({
        battleId: battle.id,
        round: event.round,
        resolvedAt: new Date(event.at),
        losses: event.losses,
        sizeOne: event.sizes[0],
        sizeTwo: event.sizes[1],
        conditions: event.conditions,
      });
      return;
    case 'army_retreated': {
      const loser = army(event.armyId);
      const lost = unitTotal(event.losses);
      await postLosses(
        ctx,
        tx,
        military,
        { [loser.id]: event.losses },
        { [loser.id]: event.recovered },
        event,
        `${loser.name} retreated from ${place}`,
      );
      await notify(
        loser.ownerPlayerId,
        `${loser.name} got away from ${place}, leaving ${lost} behind.`,
      );
      return;
    }
    case 'army_destroyed': {
      const fallen = army(event.armyId);
      await notify(fallen.ownerPlayerId, `${fallen.name} was destroyed: ${place}.`);
      return;
    }
    case 'battle_ended':
      for (const playerId of playersIn(battle)) {
        const side = battle.participants.find((p) => p.ownerId === playerId)?.side;
        const outcome =
          event.winner === null
            ? 'Nobody survived'
            : event.winner === side
              ? 'You won'
              : 'You lost';
        await notify(playerId, `${outcome}: ${place}.`);
      }
      await awardTrophies(tx, military.simulation.registry, military.worldId, battle, event.at);
  }
}

/**
 * The fallen leave the game through the ledger, like everything else. Some of
 * them make it to a hospital instead, and some guns end up as scrap (spec 14.13).
 */
async function postLosses(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  losses: Readonly<Record<string, Record<string, number>>>,
  recovered: Readonly<Record<string, readonly Recovery[]>>,
  event: BattleOccurrence,
  description: string,
): Promise<void> {
  if (Object.values(losses).every((units) => unitTotal(units) === 0)) return;
  const graveyard = await getSystemAccountId(tx, military.worldId, 'battle');
  const finds = Object.entries(recovered).flatMap(([armyId, list]) =>
    list.map((recovery) => ({ armyId, ...recovery })),
  );
  const places = new Map(
    finds.length === 0
      ? []
      : (await loadBuildings(tx, { ids: finds.map((f) => f.buildingId) })).map(
          (b) => [b.id, b] as const,
        ),
  );
  const placeOf = (id: string) => {
    const found = places.get(id);
    if (!found) throw new Error(`Building ${id} is not standing`);
    return found;
  };
  const saved = (armyId: string) =>
    finds
      .filter((f) => f.armyId === armyId)
      .reduce<Record<string, number>>((sum, f) => addUnits(sum, f.units), {});
  await postTransaction(tx, {
    worldId: military.worldId,
    type: 'BATTLE_LOSSES',
    actorPlayerId: null,
    reference: { type: 'battle', id: event.battleId },
    description,
    gameTime: event.at,
    entries: [
      ...Object.entries(losses).flatMap(([armyId, units]) =>
        transferEntries(
          recordOf(military, armyId).inventoryAccountId,
          graveyard,
          subtractUnits(units, saved(armyId)),
        ),
      ),
      ...finds.flatMap(({ armyId, buildingId, units, goods }) => {
        const into = placeOf(buildingId).inventoryAccountId;
        return [
          ...transferEntries(recordOf(military, armyId).inventoryAccountId, into, units),
          ...transferEntries(graveyard, into, goods),
        ];
      }),
    ],
  });
  for (const { armyId, buildingId, first, units } of finds) {
    const building = placeOf(buildingId);
    await publishToPlayer(tx, building.ownerPlayerId, 'player.building.changed', { buildingId });
    if (!first) continue;
    const army = recordOf(military, armyId);
    const own = army.ownerPlayerId === building.ownerPlayerId;
    const whose = own ? army.name : foreignArmyName(army);
    const what = unitTotal(units) > 0 ? 'The wounded' : 'What is left of the guns and vehicles';
    const place = `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`;
    await publishToPlayer(tx, building.ownerPlayerId, 'player.notification', {
      message: `${what} of ${whose} arrive at your ${place}.`,
    });
  }
}

const playersIn = (battle: BattleState) => new Set(battle.participants.map((p) => p.ownerId));

export function recordOf(military: Military, armyId: string): ArmyRecord {
  const found = military.records.get(armyId);
  if (!found) throw new Error(`Army ${armyId} is not loaded`);
  return found;
}

const toDate = (time: number | null) => (time === null ? null : new Date(time));

export const toArmyState = ({
  army,
  units,
  supplies,
}: Holdings & { army: ArmyRecord }): ArmyState => ({
  id: army.id,
  ownerId: army.ownerPlayerId,
  units,
  supplies,
  stance: army.stance,
  wounds: { ...army.wounds },
  woundedAt: army.woundedAt.getTime(),
  bombard: army.bombard,
  nextBombardAt: army.nextBombardAt?.getTime() ?? null,
  safeConduct: army.safeConductPlayerId,
  convoy: army.targetConvoyId,
  raiding: army.raiding,
  leg: legOf(army),
  battleId: army.battleId,
  engageableFrom: army.engageableFrom.getTime(),
  pursuing: army.pursuitTargetArmyId,
  joining:
    army.joinBattleId && army.joinSide
      ? { battleId: army.joinBattleId, side: army.joinSide }
      : null,
  victoryBattleId: army.victoryBattleId,
  target: targetOf(army),
  nextStrikeAt: army.nextStrikeAt?.getTime() ?? null,
});

/** With its armies in a fixed order, so that every calculation over them repeats exactly. */
const toBattleState = (
  b: BattleRow,
  participants: readonly BattleParticipantRow[],
): BattleState => ({
  id: b.id,
  name: b.name,
  seed: b.seed,
  location: { x: b.locationX, y: b.locationY },
  startedAt: b.startedAt.getTime(),
  completedAt: b.completedAt?.getTime() ?? null,
  nextRoundAt: b.nextRoundAt?.getTime() ?? null,
  round: b.round,
  winner: b.winner,
  participants: participants
    .toSorted(
      (p, q) => p.joinedAt.getTime() - q.joinedAt.getTime() || (p.armyId < q.armyId ? -1 : 1),
    )
    .map((p) => ({
      armyId: p.armyId,
      ownerId: p.ownerPlayerId,
      side: p.side,
      status: p.status,
      joinedAt: p.joinedAt.getTime(),
      leftAt: p.leftAt?.getTime() ?? null,
      initialUnits: { ...p.initialUnits },
      losses: { ...p.losses },
      dugIn: p.dugIn,
    })),
});
