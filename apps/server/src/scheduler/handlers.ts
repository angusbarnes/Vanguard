import type { Transaction } from '@vanguard/db';
import { DAY_MS, MINUTE_MS } from '@vanguard/game-engine';
import { announceArrival } from '../armies/orders';
import { withMilitary } from '../battles/military';
import { chargeServerTariff } from '../bank/service';
import { completeConstruction } from '../buildings/construction';
import { runAutoCollection, runOfflineCollection } from '../buildings/collection';
import { completeJob } from '../buildings/jobs';
import type { GameContext } from '../context';
import { completeResearch } from '../research/service';
import { expireTrade } from '../trade/service';
import type { ScheduledEventType } from './events';

export interface DueEvent {
  worldId: string;
  entityId: string;
  /**
   * Game time the event was due, in ms. Handlers treat this as "now", so
   * results do not depend on how late the worker got to it. For a real-time
   * event, the game time at that moment.
   */
  dueGameTime: number;
  /** The real time a real-time event was due, in ms; null for a game event. */
  dueRealTime: number | null;
}

export interface EventHandler {
  handle: (ctx: GameContext, tx: Transaction, event: DueEvent) => Promise<void>;
  /** For repeating events: time between occurrences, in ms, on the event's own clock. */
  repeatEvery?: (ctx: GameContext) => number;
}

type Handle = EventHandler['handle'];

/**
 * Brings armies and battles up to the moment of the event before handling it.
 * However late the worker is, everything then happens in its proper order.
 */
const inStep =
  (handle: Handle): Handle =>
  async (ctx, tx, event) => {
    await withMilitary(ctx, tx, event.worldId, () => handle(ctx, tx, event), event.dueGameTime);
  };

export type EventHandlers = Record<ScheduledEventType, EventHandler>;

export const eventHandlers: EventHandlers = {
  BUILDING_CONSTRUCTION_COMPLETE: { handle: inStep(completeConstruction) },
  MANUFACTURING_COMPLETE: { handle: inStep(completeJob) },
  RESEARCH_COMPLETE: { handle: inStep(completeResearch) },
  ARMY_ARRIVAL: { handle: inStep(announceArrival) },
  SERVER_TARIFF: { handle: inStep(chargeServerTariff), repeatEvery: () => DAY_MS },
  TRADE_EXPIRY: { handle: inStep(expireTrade) },
  // Being in step is all it takes. That finishes repairs, and sets the alarm for what comes next.
  BUILDING_REPAIR_COMPLETE: { handle: inStep(async () => undefined) },
  MILITARY_UPDATE: { handle: inStep(async () => undefined) },
  OFFLINE_COLLECTION: { handle: inStep(runOfflineCollection) },
  AUTO_COLLECTION: {
    handle: inStep(runAutoCollection),
    repeatEvery: (ctx) => ctx.definitions.config.autoCollectionIntervalMinutes * MINUTE_MS,
  },
};
