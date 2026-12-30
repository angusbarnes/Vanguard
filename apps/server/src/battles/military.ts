import { randomUUID } from 'node:crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import {
  armies,
  battleParticipants,
  battleRounds,
  battles,
  buildings,
  worlds,
  type BattleParticipantRow,
  type BattleRow,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import {
  advanceMilitary,
  isMoving,
  nextMilitaryMoment,
  splitContents,
  tileCentre,
  transferEntries,
  unitTotal,
  type ArmyState,
  type BattleState,
  type BuildingState,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from '@vanguard/game-engine';
import { getBalancesByAccount, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import {
  armyName,
  legColumns,
  legOf,
  loadArmies,
  targetOf,
  toArmy,
  withUnits,
  type ArmyRecord,
} from '../armies/records';
import { getGameTime } from '../clock/service';
import { finishRepairs, nextRepairEnd } from '../buildings/damage';
import { resumeProduction } from '../buildings/jobs';
import { loadBuildings, loadCurrentJobs } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { knownCompletions, loadResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import { lockWorld } from '../world/service';
import { newBattleSeed } from './seeds';
import { insertGuards, recordAtBuilding } from './sieges';
import { awardTrophies } from './trophies';

/**
 * Connects the military simulation in the game engine to the database.
 *
 * `withMilitary` is the only way to change an army or a battle. It locks the
 * world, brings the simulation up to the present, runs the command, and lets
 * the simulation react to it. A command therefore never sees a situation in
 * which something overdue has not happened yet, however late the worker is.
 *
 * Commands about buildings and research go through it as well, because armies
 * can change what those commands depend on.
 */

export interface Military {
  /** Game time, ms. */
  now: number;
  worldId: string;
  simulation: SimulationContext;
  state: MilitaryState;
  /** What the simulation does not need to know: names, numbers and accounts. */
  records: Map<string, ArmyRecord>;
}

export async function withMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  command: (military: Military) => Promise<void> = async () => undefined,
  /** Game time (ms) that counts as the present, for events that are processed late. */
  until?: number,
): Promise<Military> {
  const { militaryUpdatedAt } = await lockWorld(tx, worldId);
  const now = until ?? (await getGameTime(ctx, tx, worldId));
  const military = await loadMilitary(ctx, tx, worldId, now, militaryUpdatedAt);
  await catchUpWithRepairs(ctx, tx, military);
  await command(military);
  // The command may have changed what is inside a building, or the building itself.
  military.state.buildings = await loadStandingBuildings(ctx, tx, worldId);
  await catchUp(ctx, tx, military, now);
  await tx
    .update(worlds)
    .set({ militaryUpdatedAt: new Date(military.state.now) })
    .where(eq(worlds.id, worldId));
  await setAlarm(tx, military);
  await resumeProduction(ctx, tx, worldId, military.state.now);
  return military;
}

/**
 * Runs a command about buildings or research in its own transaction, when it is
 * its turn in the world and everything overdue has happened.
 */
export async function runInWorld<T>(
  ctx: GameContext,
  worldId: string,
  command: (tx: Transaction, now: number, military: Military) => Promise<T>,
): Promise<T> {
  return ctx.db.transaction(async (tx) => {
    const result: { value?: T } = {};
    await withMilitary(ctx, tx, worldId, async (military) => {
      result.value = await command(tx, military.now, military);
    });
    return result.value as T;
  });
}

/** At start-up: makes sure that the simulation goes on, without running ahead of other events. */
export async function resumeMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
): Promise<void> {
  const { militaryUpdatedAt } = await lockWorld(tx, worldId);
  const now = await getGameTime(ctx, tx, worldId);
  await setAlarm(tx, await loadMilitary(ctx, tx, worldId, now, militaryUpdatedAt));
}

async function setAlarm(tx: Transaction, { simulation, state, worldId }: Military): Promise<void> {
  const next = nextMilitaryMoment(simulation, state);
  if (next !== null) {
    // Only an alarm clock: what happens then is decided by the state.
    await scheduleEvent(tx, {
      worldId,
      type: 'MILITARY_UPDATE',
      entityType: 'world',
      entityId: worldId,
      dueGameTime: next,
    });
  }
}

async function loadMilitary(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  now: number,
  updatedAt: Date | null,
): Promise<Military> {
  const loaded = await withUnits(tx, await loadArmies(tx, eq(armies.worldId, worldId)));
  // Those still going on, and those whose victors still stand side by side.
  const victories = loaded.flatMap(({ army }) => army.victoryBattleId ?? []);
  const wonTogether = victories.length > 0 ? inArray(battles.id, victories) : undefined;
  const battleRows = await tx
    .select()
    .from(battles)
    .where(and(eq(battles.worldId, worldId), or(eq(battles.status, 'active'), wonTogether)));
  const participants = await loadParticipants(
    tx,
    battleRows.map((b) => b.id),
  );
  const standing = await loadStandingBuildings(ctx, tx, worldId);
  // Whoever owns a building may have an army at any moment, when its units come out.
  const owners = [
    ...new Set([
      ...loaded.map(({ army }) => army.ownerPlayerId),
      ...[...standing.values()].map((b) => b.ownerId),
    ]),
  ];
  const research = await loadResearch(ctx.definitions, tx, worldId, owners);
  return {
    now,
    worldId,
    simulation: { registry: ctx.definitions, newId: randomUUID, newSeed: newBattleSeed },
    state: {
      armies: new Map(loaded.map(({ army, units }) => [army.id, toArmyState(army, units)])),
      battles: new Map(battleRows.map((b) => [b.id, toBattleState(b, participants)])),
      buildings: standing,
      now: updatedAt?.getTime() ?? 0,
      research: new Map(owners.map((id) => [id, knownCompletions(research.get(id))])),
      changedArmies: new Set(),
      changedBattles: new Set(),
    },
    records: new Map(loaded.map(({ army }) => [army.id, army])),
  };
}

/** Buildings as the simulation sees them, with the units that are inside or being trained. */
async function loadStandingBuildings(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
): Promise<Map<string, BuildingState>> {
  const records = await loadBuildings(tx, eq(buildings.worldId, worldId));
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
        },
      ];
    }),
  );
}

/**
 * Repairs change what armies find at a building. So the simulation runs up to
 * the end of each one that is due, and then goes on with the building whole.
 */
async function catchUpWithRepairs(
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

/** Lets the simulation run up to a moment, and stores everything that changed. */
async function catchUp(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  until: number,
): Promise<void> {
  const { state, simulation } = military;
  const log = advanceMilitary(simulation, state, until);
  // New armies first: battles refer to them.
  for (const occurrence of log) {
    if (occurrence.type === 'guards_deployed') await insertGuards(tx, military, occurrence);
  }
  await storeBattles(tx, military);
  for (const occurrence of log) {
    if ('buildingId' in occurrence) await recordAtBuilding(ctx, tx, military, occurrence);
    else await record(tx, military, occurrence);
  }
  await storeArmies(tx, military);
  state.changedArmies.clear();
  state.changedBattles.clear();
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
    await tx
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
      .onConflictDoUpdate({ target: battles.id, set: row });
    for (const p of battle.participants) {
      const participant = {
        status: p.status,
        joinedAt: new Date(p.joinedAt),
        leftAt: toDate(p.leftAt),
        initialUnits: p.initialUnits,
        losses: p.losses,
        wounds: p.wounds,
      };
      await tx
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
        });
    }
    await publishToWorld(tx, worldId, 'world.battle.changed', { battleId: id });
  }
}

async function storeArmies(tx: Transaction, military: Military): Promise<void> {
  const { state, worldId, now } = military;
  for (const id of state.changedArmies) {
    const army = state.armies.get(id);
    const record = recordOf(military, id);
    if (!army) {
      await tx
        .update(armies)
        .set({ ...NO_ORDERS, status: 'disbanded' })
        .where(eq(armies.id, id));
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
    };
    await tx.update(armies).set(columns).where(eq(armies.id, id));
    Object.assign(record, columns);
    if (isMoving(army.leg, now)) {
      await scheduleEvent(tx, {
        worldId,
        type: 'ARMY_ARRIVAL',
        entityType: 'army',
        entityId: id,
        dueGameTime: army.leg.arrivalAt,
      });
    }
    await publishToWorld(tx, worldId, 'world.army.changed', toArmy(record, army.units, false));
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
};

type BattleOccurrence = Exclude<MilitaryOccurrence, { buildingId: string }>;

/** Writes the ledger, the history and the notifications for one occurrence of a battle. */
async function record(tx: Transaction, military: Military, event: BattleOccurrence): Promise<void> {
  const battle = military.state.battles.get(event.battleId);
  if (!battle) throw new Error(`Battle ${event.battleId} is not loaded`);
  const coordinates = `(${Math.floor(battle.location.x)}, ${Math.floor(battle.location.y)})`;
  const place = `${battle.name} ${coordinates}`;
  const army = (id: string) => recordOf(military, id);
  const foreignName = (a: ArmyRecord) => `${a.ownerName}'s ${armyName(a)}`;
  const notify = (playerId: string, message: string) =>
    publishToPlayer(tx, playerId, 'player.notification', { message });

  switch (event.type) {
    case 'battle_started': {
      const [a, b] = event.armyIds.map(army) as [ArmyRecord, ArmyRecord];
      await notify(a.ownerPlayerId, `${armyName(a)} is fighting ${foreignName(b)}: ${place}.`);
      await notify(b.ownerPlayerId, `${armyName(b)} is fighting ${foreignName(a)}: ${place}.`);
      return;
    }
    case 'army_joined': {
      const newcomer = army(event.armyId);
      for (const playerId of playersIn(battle)) {
        const own = playerId === newcomer.ownerPlayerId;
        const name = own ? armyName(newcomer) : foreignName(newcomer);
        await notify(playerId, `${name} joined the fight: ${place}.`);
      }
      return;
    }
    case 'round_fought':
      await postLosses(tx, military, event.losses, event, `Round ${event.round} of ${place}`);
      await tx.insert(battleRounds).values({
        battleId: battle.id,
        round: event.round,
        resolvedAt: new Date(event.at),
        losses: event.losses,
        sizeOne: event.sizes[0],
        sizeTwo: event.sizes[1],
      });
      return;
    case 'army_retreated': {
      const loser = army(event.armyId);
      const lost = unitTotal(event.losses);
      await postLosses(
        tx,
        military,
        { [loser.id]: event.losses },
        event,
        `${armyName(loser)} retreated from ${place}`,
      );
      await notify(
        loser.ownerPlayerId,
        `${armyName(loser)} got away from ${place}, leaving ${lost} behind.`,
      );
      return;
    }
    case 'army_destroyed': {
      const fallen = army(event.armyId);
      await notify(fallen.ownerPlayerId, `${armyName(fallen)} was destroyed: ${place}.`);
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

/** The fallen leave the game through the ledger, like everything else. */
async function postLosses(
  tx: Transaction,
  military: Military,
  losses: Readonly<Record<string, Record<string, number>>>,
  event: BattleOccurrence,
  description: string,
): Promise<void> {
  if (Object.values(losses).every((units) => unitTotal(units) === 0)) return;
  const graveyard = await getSystemAccountId(tx, military.worldId, 'battle');
  await postTransaction(tx, {
    worldId: military.worldId,
    type: 'BATTLE_LOSSES',
    actorPlayerId: null,
    reference: { type: 'battle', id: event.battleId },
    description,
    gameTime: event.at,
    entries: Object.entries(losses).flatMap(([armyId, units]) =>
      transferEntries(recordOf(military, armyId).inventoryAccountId, graveyard, units),
    ),
  });
}

const playersIn = (battle: BattleState) => new Set(battle.participants.map((p) => p.ownerId));

export function recordOf(military: Military, armyId: string): ArmyRecord {
  const found = military.records.get(armyId);
  if (!found) throw new Error(`Army ${armyId} is not loaded`);
  return found;
}

const toDate = (time: number | null) => (time === null ? null : new Date(time));

export const toArmyState = (army: ArmyRecord, units: Record<string, number>): ArmyState => ({
  id: army.id,
  ownerId: army.ownerPlayerId,
  units,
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
    .filter((p) => p.battleId === b.id)
    .map((p) => ({
      armyId: p.armyId,
      ownerId: p.ownerPlayerId,
      side: p.side,
      status: p.status,
      joinedAt: p.joinedAt.getTime(),
      leftAt: p.leftAt?.getTime() ?? null,
      initialUnits: p.initialUnits,
      losses: p.losses,
      wounds: p.wounds,
    })),
});

/** In a fixed order, so that every calculation over them repeats exactly. */
export async function loadParticipants(
  db: DbExecutor,
  battleIds: readonly string[],
): Promise<BattleParticipantRow[]> {
  if (battleIds.length === 0) return [];
  return db
    .select()
    .from(battleParticipants)
    .where(inArray(battleParticipants.battleId, [...battleIds]))
    .orderBy(battleParticipants.joinedAt, battleParticipants.armyId);
}
