import type { DbExecutor } from '@vanguard/db';
import { HOUR_MS } from '@vanguard/game-engine';
import { loadMilitary, nextMoment } from '../battles/military';
import { nextRepairEnd } from '../buildings/damage';
import { isJobDue } from '../buildings/records';
import { getGameTime, getGameTimeAtReal } from '../clock/service';
import type { GameContext } from '../context';
import { loadResearch } from '../research/service';
import { memoryOf } from '../world/memory';

/**
 * What the world is waiting for (spec 19.2). Nothing is scheduled: when a
 * building is finished or an army arrives is part of the building or the army,
 * and is read from there. So no timer can be forgotten or left over.
 */

/** In the order in which things happen that are due at the same moment. */
const TIMER_TYPES = [
  // First, because the others bring armies up to their moment without announcing them.
  'ARMY_ARRIVAL',
  // Armies, battles, convoys and repairs.
  'WORLD_SIMULATION',
  'BUILDING_CONSTRUCTION_COMPLETE',
  'MANUFACTURING_COMPLETE',
  'RESEARCH_COMPLETE',
  'TRADE_EXPIRY',
  // After that, so that an order whose offer has just expired is posted again.
  'TRADE_ORDER',
  'OFFLINE_COLLECTION',
  // After everything that it could collect.
  'AUTO_COLLECTION',
  // After that, so that it takes along what was just brought.
  'CONVOY_SCHEDULE',
  'SERVER_TARIFF',
] as const;

export type TimerType = (typeof TIMER_TYPES)[number];

/**
 * A moment on one of the two clocks (spec 5.6), in ms. Game time follows the
 * speed of the world and stops while it is paused: production, building, armies.
 * Real time does neither: agreements between players, and time spent away. Every
 * new timer has to say which it follows.
 */
type Due = { gameTime: number } | { realTime: number };

interface Waiting {
  type: TimerType;
  entityId: string;
  due: Due;
}

export interface Timer {
  type: TimerType;
  /** What it is about: a building, job, research project, offer, player, convoy schedule, or the world. */
  entityId: string;
  /** The game time it is due, in ms. For one in real time, the game time at that moment. */
  gameTime: number;
  /** The real time it is due, in ms; null for one in game time. */
  realTime: number | null;
}

/** The same for the same timer, however often it is looked up. */
export const timerKey = (t: Timer): string =>
  `${t.type}:${t.entityId}:${t.realTime === null ? t.gameTime : `real:${t.realTime}`}`;

/** The first timer that is due, unless it is to be passed over. Reads memory only. */
export async function findDueTimer(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
  realNow: number,
  passOver: (timer: Timer) => boolean = () => false,
): Promise<Timer | null> {
  const gameNow = await getGameTime(ctx, db, worldId, realNow);
  let first: Timer | null = null;
  for (const { type, entityId, due } of await waitingIn(ctx, db, worldId)) {
    const isReal = 'realTime' in due;
    if (isReal ? due.realTime > realNow : due.gameTime > gameNow) continue;
    const timer: Timer = {
      type,
      entityId,
      // Its place among the others, so that it makes no difference how late the server is.
      gameTime: isReal ? await getGameTimeAtReal(db, worldId, due.realTime) : due.gameTime,
      realTime: isReal ? due.realTime : null,
    };
    if ((!first || compareTimers(timer, first) < 0) && !passOver(timer)) first = timer;
  }
  return first;
}

/** One fixed order, so that catching up gives the same world however late it happens. */
export const compareTimers = (a: Timer, b: Timer): number =>
  a.gameTime - b.gameTime ||
  TIMER_TYPES.indexOf(a.type) - TIMER_TYPES.indexOf(b.type) ||
  (a.realTime ?? 0) - (b.realTime ?? 0) ||
  (a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0);

async function waitingIn(ctx: GameContext, db: DbExecutor, worldId: string): Promise<Waiting[]> {
  const memory = memoryOf(db);
  const world = memory.worlds.get(worldId);
  if (!world) return [];
  const waiting: Waiting[] = [];
  const inGame = (type: TimerType, entityId: string, at: number | null | undefined) => {
    // Rounded up: at a whole moment before it, nothing would have happened yet.
    if (at != null) waiting.push({ type, entityId, due: { gameTime: Math.ceil(at) } });
  };
  const inReality = (type: TimerType, entityId: string, realTime: number | undefined) => {
    if (realTime !== undefined) waiting.push({ type, entityId, due: { realTime } });
  };

  const simulatedUntil = world.militaryUpdatedAt?.getTime() ?? 0;
  for (const { arrivalAt } of memory.armies.by('world', worldId)) {
    const at = arrivalAt.getTime();
    // One for all that arrive together: it brings the world up to that moment.
    if (at > simulatedUntil) inGame('ARMY_ARRIVAL', worldId, at);
  }
  inGame('WORLD_SIMULATION', worldId, await militaryMoment(ctx, db, worldId));
  inGame('WORLD_SIMULATION', worldId, await nextRepairEnd(db, worldId));

  for (const b of memory.buildings.by('world', worldId)) {
    if (b.status === 'under_construction') {
      inGame('BUILDING_CONSTRUCTION_COMPLETE', b.id, b.constructionCompletesAt.getTime());
    }
  }
  for (const job of memory.jobs.all()) {
    const building = memory.buildings.get(job.buildingId);
    const at = job.completesAt.getTime();
    // In a damaged building it waits for the repairs, which give it another time.
    if (building?.worldId === worldId && isJobDue(ctx.definitions, building, job, at)) {
      inGame('MANUFACTURING_COMPLETE', job.id, at);
    }
  }
  const researchers = memory.research
    .all()
    .filter((r) => r.worldId === worldId && r.status === 'in_progress')
    .map((r) => r.playerId);
  for (const { project } of (
    await loadResearch(ctx.definitions, db, worldId, researchers)
  ).values()) {
    if (project) inGame('RESEARCH_COMPLETE', project.row.id, project.completesAt);
  }

  for (const offer of memory.offers.by('world', worldId)) {
    inReality('TRADE_EXPIRY', offer.id, offer.expiresAt.getTime());
  }
  for (const order of memory.tradeOrders.by('world', worldId)) {
    inReality('TRADE_ORDER', order.id, order.nextPostAt?.getTime());
  }
  const patience = ctx.definitions.config.offlineCollectionHours * HOUR_MS;
  for (const { playerId, since, finalCollectionDone } of memory.absences.by('world', worldId)) {
    if (!finalCollectionDone) {
      inReality('OFFLINE_COLLECTION', playerId, since.getTime() + patience);
    }
  }
  for (const schedule of memory.schedules.by('world', worldId)) {
    inGame('CONVOY_SCHEDULE', schedule.id, schedule.nextDepartureAt?.getTime());
  }
  inGame('AUTO_COLLECTION', worldId, world.nextCollectionAt?.getTime());
  inReality('SERVER_TARIFF', worldId, world.nextTariffAt?.getTime());
  return waiting;
}

/** Every turn that advances the armies leaves this behind, so it is rarely worked out here. */
async function militaryMoment(
  ctx: GameContext,
  db: DbExecutor,
  worldId: string,
): Promise<number | null> {
  const { militaryMoments, worlds } = memoryOf(db);
  let moment = militaryMoments.get(worldId);
  if (moment === undefined) {
    const simulatedUntil = worlds.get(worldId)?.militaryUpdatedAt?.getTime() ?? 0;
    moment = nextMoment(await loadMilitary(ctx, db, worldId, simulatedUntil));
    militaryMoments.set(worldId, moment);
  }
  return moment;
}
