import { playerAbsences, worlds, type Transaction } from '@vanguard/db';
import { DAY_MS, MINUTE_MS, nextOccurrence, type DefinitionRegistry } from '@vanguard/game-engine';
import { announceArrivals, armiesArrivingAt } from '../armies/orders';
import { chargeServerTariff } from '../bank/service';
import { runAutoCollection, runOfflineCollection } from '../buildings/collection';
import { completeConstruction } from '../buildings/construction';
import { completeJob } from '../buildings/jobs';
import type { GameContext } from '../context';
import { runSchedule, skipDeparture } from '../logistics/schedules';
import { completeResearch } from '../research/service';
import { runTradeOrder, skipTradeOrder } from '../trade/orders';
import { expireTrade } from '../trade/service';
import { withMilitary } from '../world/commands';
import { changeRow, inWorld, memoryOf } from '../world/memory';
import type { TimerType } from './timers';

export interface DueEvent {
  worldId: string;
  entityId: string;
  /**
   * Game time the event was due, in ms. Handlers treat this as "now", so
   * results do not depend on how late the server got to it. For a real-time
   * event, the game time at that moment.
   */
  dueGameTime: number;
  /** The real time a real-time event was due, in ms; null for a game event. */
  dueRealTime: number | null;
}

type Handle = (ctx: GameContext, tx: Transaction, event: DueEvent) => Promise<void>;

export interface TimerHandler {
  handle: Handle;
  /**
   * It goes on all the time, and nobody would miss it if it happened again after
   * a crash. So it can be saved later, and works without the database (spec 4.4).
   */
  isRoutine?: boolean;
  /**
   * Stores that it has happened, for timers that the world does not show by
   * itself. Also used to skip an occurrence that keeps failing.
   */
  moveOn?: Handle;
}

export type TimerHandlers = Record<TimerType, TimerHandler>;

/**
 * Brings armies and battles up to the moment of the event before handling it.
 * However late the server is, everything then happens in its proper order.
 */
const inStep =
  (handle: Handle): Handle =>
  async (ctx, tx, event) => {
    await withMilitary(ctx, tx, event.worldId, () => handle(ctx, tx, event), event.dueGameTime);
  };

export const collectionInterval = ({ config }: DefinitionRegistry): number =>
  config.autoCollectionIntervalMinutes * MINUTE_MS;

/*
 * The handlers are called through functions of their own, because these modules
 * also import each other: the functions may not exist yet while this is read.
 */
export const timerHandlers: TimerHandlers = {
  ARMY_ARRIVAL: {
    handle: async (ctx, tx, event) => {
      const { worldId, dueGameTime: at } = event;
      const arriving = armiesArrivingAt(tx, worldId, at);
      await inStep(() => announceArrivals(tx, arriving, at))(ctx, tx, event);
    },
  },
  // Being in step is all it takes. That also finishes repairs.
  WORLD_SIMULATION: { handle: inStep(async () => undefined) },
  BUILDING_CONSTRUCTION_COMPLETE: {
    handle: inStep((ctx, tx, event) => completeConstruction(ctx, tx, event)),
  },
  MANUFACTURING_COMPLETE: {
    isRoutine: true,
    handle: inStep((ctx, tx, event) => completeJob(ctx, tx, event)),
  },
  RESEARCH_COMPLETE: { handle: inStep((ctx, tx, event) => completeResearch(ctx, tx, event)) },
  TRADE_EXPIRY: { handle: inStep((ctx, tx, event) => expireTrade(ctx, tx, event)) },
  TRADE_ORDER: {
    handle: inStep((ctx, tx, event) => runTradeOrder(ctx, tx, event)),
    moveOn: async (ctx, tx, event) => skipTradeOrder(ctx, tx, event),
  },
  OFFLINE_COLLECTION: {
    handle: inStep((ctx, tx, event) => runOfflineCollection(ctx, tx, event)),
    moveOn: async (_ctx, tx, { worldId, entityId }) => {
      const key = inWorld(worldId, entityId);
      if (!memoryOf(tx).absences.get(key)) return;
      changeRow(tx, playerAbsences, key, { finalCollectionDone: true });
    },
  },
  AUTO_COLLECTION: {
    isRoutine: true,
    handle: inStep((ctx, tx, event) => runAutoCollection(ctx, tx, event)),
    moveOn: async (ctx, tx, { worldId, dueGameTime }) => {
      const next = nextOccurrence(dueGameTime, collectionInterval(ctx.definitions));
      changeRow(tx, worlds, worldId, { nextCollectionAt: new Date(next) });
    },
  },
  CONVOY_SCHEDULE: {
    handle: async (ctx, tx, { worldId, entityId, dueGameTime }) => {
      await withMilitary(
        ctx,
        tx,
        worldId,
        (military) => runSchedule(ctx, tx, military, entityId),
        dueGameTime,
      );
    },
    moveOn: async (_ctx, tx, { entityId, dueGameTime }) => skipDeparture(tx, entityId, dueGameTime),
  },
  SERVER_TARIFF: {
    handle: inStep((ctx, tx, event) => chargeServerTariff(ctx, tx, event)),
    moveOn: async (_ctx, tx, { worldId, dueRealTime }) => {
      if (dueRealTime === null) throw new Error('The tariff follows the real clock');
      const next = nextOccurrence(dueRealTime, DAY_MS);
      changeRow(tx, worlds, worldId, { nextTariffAt: new Date(next) });
    },
  },
};
