import type { Transaction } from '@vanguard/db';
import { MINUTE_MS } from '@vanguard/game-engine';
import { announceArrival } from '../armies/orders';
import { withMilitary } from '../battles/military';
import { completeConstruction } from '../buildings/construction';
import { runAutoCollection } from '../buildings/collection';
import { completeJob } from '../buildings/jobs';
import type { GameContext } from '../context';
import { completeResearch } from '../research/service';
import type { ScheduledEventType } from './events';

export interface DueEvent {
  worldId: string;
  entityId: string;
  /**
   * Game time the event was due, in ms. Handlers treat this as "now", so
   * results do not depend on how late the worker got to it.
   */
  dueGameTime: number;
}

export interface EventHandler {
  handle: (ctx: GameContext, tx: Transaction, event: DueEvent) => Promise<void>;
  /** For repeating events: game time between occurrences, in ms. */
  repeatEvery?: (ctx: GameContext) => number;
}

export type EventHandlers = Record<ScheduledEventType, EventHandler>;

export const eventHandlers: EventHandlers = {
  BUILDING_CONSTRUCTION_COMPLETE: { handle: completeConstruction },
  MANUFACTURING_COMPLETE: { handle: completeJob },
  RESEARCH_COMPLETE: { handle: completeResearch },
  ARMY_ARRIVAL: { handle: announceArrival },
  // Runs up to the present in one go, however many rounds are overdue.
  MILITARY_UPDATE: {
    handle: async (ctx, tx, event) => void (await withMilitary(ctx, tx, event.worldId)),
  },
  AUTO_COLLECTION: {
    handle: runAutoCollection,
    repeatEvery: (ctx) => ctx.definitions.config.autoCollectionIntervalMinutes * MINUTE_MS,
  },
};
