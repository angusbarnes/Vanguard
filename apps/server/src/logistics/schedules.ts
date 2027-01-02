import {
  convoys,
  convoySchedules,
  type ConvoyScheduleRow,
  type DbExecutor,
  type Transaction,
  type WorldRow,
} from '@vanguard/db';
import {
  canSchedule,
  MINUTE_MS,
  researchEffects,
  scheduledLoad,
  transferEntries,
} from '@vanguard/game-engine';
import type {
  ConvoySchedule,
  convoyScheduleRequestSchema,
  ScheduleOutcome,
} from '@vanguard/shared';
import type { z } from 'zod';
import { AppError } from '../api/errors';
import { getBalances } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { Military } from '../battles/military';
import { loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { knownCompletions, loadResearch } from '../research/service';
import { runInWorld } from '../world/commands';
import { addRow, changeRow, deleteRow, memoryOf } from '../world/memory';
import { launchConvoy } from './convoy-records';
import { announceStore, centreOf, loadStores, placeOf } from './convoys';
import { readyEscort } from './escorts';
import { isAtWork } from './sources';
import { loadStoreRooms } from './space';

/** Convoys that leave again and again by themselves (spec 8.15). */

export const schedulesOf = (
  db: DbExecutor,
  worldId: string,
  playerId: string,
): ConvoyScheduleRow[] =>
  memoryOf(db)
    .schedules.by('owner', playerId)
    .filter((s) => s.worldId === worldId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));

export const toSchedule = (s: ConvoyScheduleRow): ConvoySchedule => ({
  id: s.id,
  fromBuildingId: s.fromBuildingId,
  toBuildingId: s.toBuildingId,
  goods: s.goods,
  intervalMinutes: s.intervalMinutes,
  paused: s.nextDepartureAt === null,
  escortArmyId: s.escortArmyId,
  nextDepartureAt: s.nextDepartureAt?.toISOString() ?? null,
  lastOutcome: s.lastOutcome,
});

const announceSchedules = (tx: Transaction, playerId: string) =>
  publishToPlayer(tx, playerId, 'player.schedules.changed', {});

/** How many convoys a player can have, with what they have researched. */
export async function convoyLimit(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  playerId: string,
  now: number,
): Promise<number> {
  const research = await loadResearch(ctx.definitions, db, worldId, [playerId]);
  const completed = knownCompletions(research.get(playerId));
  const { convoyLimit: more } = researchEffects(ctx.definitions, completed, now);
  return ctx.definitions.config.convoy.maxPerPlayer + more;
}

/**
 * Refuses one convoy more than a player can have. A schedule always counts as one,
 * also while it is paused or none of its convoys is on the road.
 */
export async function requireFreeConvoy(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  playerId: string,
  now: number,
): Promise<void> {
  const limit = await convoyLimit(ctx, tx, worldId, playerId, now);
  const travelling = memoryOf(tx)
    .convoys.by('world', worldId)
    .filter(
      (c) => c.ownerPlayerId === playerId && c.kind === 'transfer' && c.scheduleId === null,
    ).length;
  if (travelling + schedulesOf(tx, worldId, playerId).length < limit) return;
  throw new AppError(
    409,
    'CONVOY_LIMIT_REACHED',
    `You can have ${limit} convoys, and every schedule counts as one.`,
  );
}

/** Makes a schedule, or changes one. */
export async function saveSchedule(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  /** Null for a new one. */
  scheduleId: string | null,
  input: z.output<typeof convoyScheduleRequestSchema>,
): Promise<ConvoySchedule> {
  const { config, resources, items } = ctx.definitions;
  const { min, max } = config.convoy.scheduleMinutes;
  if (input.intervalMinutes < min || input.intervalMinutes > max) {
    throw new AppError(
      400,
      'INVALID_INTERVAL',
      `Convoys can leave every ${min / 60} to ${max / 60} hours.`,
    );
  }
  for (const id of Object.keys(input.goods)) {
    if (!resources.has(id) && !items.has(id)) {
      throw new AppError(400, 'UNKNOWN_ASSET', `"${id}" is not a resource or item.`);
    }
  }
  return runInWorld(ctx, world.id, async (tx, now, { state }) => {
    const before = scheduleId === null ? null : requireSchedule(tx, world.id, playerId, scheduleId);
    const { fromBuildingId, toBuildingId, goods, intervalMinutes, escortArmyId } = input;
    if (fromBuildingId === toBuildingId) {
      throw new AppError(409, 'SAME_STORE', 'Choose two different stores.');
    }
    const [from, to] = await loadStores(ctx, tx, world.id, playerId, now, [
      fromBuildingId,
      toBuildingId,
    ]);
    if (
      !canSchedule(ctx.definitions, from!.buildingType, 'from') ||
      !canSchedule(ctx.definitions, to!.buildingType, 'to')
    ) {
      const capacity = config.convoy.scheduleMinCapacity.toLocaleString('en');
      throw new AppError(
        409,
        'NOT_FOR_SCHEDULES',
        `Scheduled convoys go between storage buildings for ${capacity} goods or more.`,
      );
    }
    if (escortArmyId !== null) {
      if (state.armies.get(escortArmyId)?.ownerId !== playerId) {
        throw new AppError(404, 'ARMY_NOT_FOUND', 'You have no such army.');
      }
      if (
        memoryOf(tx)
          .schedules.by('escort', escortArmyId)
          .some((s) => s.id !== scheduleId)
      ) {
        throw new AppError(409, 'ESCORT_TAKEN', 'That army already escorts another schedule.');
      }
    }
    if (!before) await requireFreeConvoy(ctx, tx, world.id, playerId, now);

    // The first one leaves at once. A change may bring the next one forward, but never delays it.
    const soonest = now + (before?.nextDepartureAt ? intervalMinutes * MINUTE_MS : 0);
    const next = Math.min(soonest, before?.nextDepartureAt?.getTime() ?? Infinity);
    const values = {
      fromBuildingId,
      toBuildingId,
      goods,
      intervalMinutes,
      escortArmyId,
      nextDepartureAt: input.paused ? null : new Date(next),
    };
    const row = before
      ? changeRow(tx, convoySchedules, before.id, values)
      : addRow(tx, convoySchedules, { ...values, worldId: world.id, ownerPlayerId: playerId });
    await announceSchedules(tx, playerId);
    return toSchedule(row);
  });
}

function requireSchedule(
  tx: Transaction,
  worldId: string,
  playerId: string,
  id: string,
): ConvoyScheduleRow {
  const schedule = memoryOf(tx).schedules.get(id);
  if (schedule?.ownerPlayerId !== playerId || schedule.worldId !== worldId) {
    throw new AppError(404, 'SCHEDULE_NOT_FOUND', 'You have no such schedule.');
  }
  return schedule;
}

/** Ends a schedule. A convoy of it that is on the road counts by itself from now on. */
export async function deleteSchedule(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  scheduleId: string,
): Promise<void> {
  await runInWorld(ctx, world.id, async (tx) => {
    endSchedule(tx, requireSchedule(tx, world.id, playerId, scheduleId));
    await announceSchedules(tx, playerId);
  });
}

function endSchedule(tx: Transaction, { id, worldId }: ConvoyScheduleRow): void {
  for (const convoy of memoryOf(tx).convoys.by('world', worldId)) {
    if (convoy.scheduleId === id) changeRow(tx, convoys, convoy.id, { scheduleId: null });
  }
  deleteRow(tx, convoySchedules, id);
}

/** Ends all schedules from or to a store that its owner has lost, and says how many. */
export async function endSchedulesOf(tx: Transaction, store: BuildingRecord): Promise<number> {
  const ended = schedulesOf(tx, store.worldId, store.ownerPlayerId).filter(
    (s) => s.fromBuildingId === store.id || s.toBuildingId === store.id,
  );
  for (const schedule of ended) endSchedule(tx, schedule);
  if (ended.length > 0) await announceSchedules(tx, store.ownerPlayerId);
  return ended.length;
}

/** Sends the convoy of a schedule that is due, if there is anything to send. */
export async function runSchedule(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  scheduleId: string,
): Promise<void> {
  const schedule = memoryOf(tx).schedules.get(scheduleId);
  if (!schedule) return; // It lost a store in the meantime.
  const lastOutcome = await dispatch(ctx, tx, military, schedule);
  changeRow(tx, convoySchedules, scheduleId, { lastOutcome });
  await announceSchedules(tx, schedule.ownerPlayerId);
}

async function dispatch(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  schedule: ConvoyScheduleRow,
): Promise<ScheduleOutcome> {
  const { id, worldId, ownerPlayerId, fromBuildingId, toBuildingId } = schedule;
  const { now } = military.state;
  const found = await loadBuildings(tx, { worldId, ownerPlayerId });
  const [from, to] = [fromBuildingId, toBuildingId].map((b) => found.find((f) => f.id === b));
  if (!from || !to) throw new Error(`Schedule ${id} has lost a store`);
  const isReady = (b: BuildingRecord) => statusAt(b, now) === 'active' && isAtWork(b);
  if (!isReady(from) || !isReady(to)) return 'damaged';
  // One at a time, so that a schedule never is more than one convoy.
  if (
    memoryOf(tx)
      .convoys.by('world', worldId)
      .some((c) => c.scheduleId === id)
  ) {
    return 'on_the_road';
  }
  // A convoy that could not get there would only walk out and back.
  if (military.simulation.route?.(centreOf(from), centreOf(to)).reaches === false) return 'no_way';
  const escort = await escortFor(tx, military, schedule, from);
  if (escort === 'away') return 'awaiting_escort';

  const held = await getBalances(tx, from.inventoryAccountId);
  const room = (await loadStoreRooms(ctx.definitions, tx, [to])).get(to.id)!;
  const planned = scheduledLoad(schedule.goods, held, room);
  if ('reason' in planned) return planned.reason;

  const record = await launchConvoy(tx, military, {
    ownerId: ownerPlayerId,
    kind: 'transfer',
    from: centreOf(from),
    to: { id: to.id, position: centreOf(to) },
    goods: planned.load,
    trophies: 0,
    scheduleId: id,
    ...(escort && { escort }),
  });
  await postTransaction(tx, {
    worldId,
    type: 'CONVOY_SENT',
    actorPlayerId: null,
    reference: { type: 'convoy', id: record.id },
    description: `A scheduled convoy left ${placeOf(ctx, from)} for ${placeOf(ctx, to)}`,
    gameTime: now,
    entries: transferEntries(from.inventoryAccountId, record.inventoryAccountId, planned.load),
  });
  await announceStore(tx, ownerPlayerId, from, from.inventoryAccountId);
  return 'sent';
}

/** The army that goes along; undefined if none has to. */
async function escortFor(
  tx: Transaction,
  military: Military,
  schedule: ConvoyScheduleRow,
  from: BuildingRecord,
) {
  const { id, escortArmyId, ownerPlayerId } = schedule;
  if (escortArmyId === null) return undefined;
  if (!military.state.armies.has(escortArmyId)) {
    // Better without one than never again, but the player has to know.
    changeRow(tx, convoySchedules, id, { escortArmyId: null });
    await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
      message: 'The escort of a convoy schedule is gone. Its convoys go alone from now on.',
    });
    return undefined;
  }
  return readyEscort(tx, military, schedule, from) ?? 'away';
}

/** Plans the next departure after the one that was due. */
export function skipDeparture(tx: Transaction, scheduleId: string, due: number): void {
  const schedule = memoryOf(tx).schedules.get(scheduleId);
  if (!schedule?.nextDepartureAt) return;
  changeRow(tx, convoySchedules, scheduleId, {
    nextDepartureAt: new Date(due + schedule.intervalMinutes * MINUTE_MS),
  });
}
