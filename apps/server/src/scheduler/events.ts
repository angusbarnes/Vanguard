import { scheduledEvents, type Transaction } from '@vanguard/db';

/** Scheduled game events (spec 18.9). */
export type ScheduledEventType =
  | 'BUILDING_CONSTRUCTION_COMPLETE'
  | 'BUILDING_REPAIR_COMPLETE'
  | 'AUTO_COLLECTION'
  | 'OFFLINE_COLLECTION'
  | 'MANUFACTURING_COMPLETE'
  | 'RESEARCH_COMPLETE'
  | 'ARMY_ARRIVAL'
  | 'MILITARY_UPDATE'
  | 'TRADE_EXPIRY'
  | 'SERVER_TARIFF';

/**
 * When an event is due, in ms, on one of the two clocks (spec 5.6). Game time
 * follows the speed of the world and stops while it is paused: production,
 * building, armies. Real time does neither: agreements between players, and
 * time spent away. Every new timer has to say which it follows.
 */
export type Due = { gameTime: number } | { realTime: number };

export interface NewScheduledEvent {
  worldId: string;
  type: ScheduledEventType;
  entityType:
    'building' | 'world' | 'production_job' | 'player_research' | 'army' | 'player' | 'trade_offer';
  entityId: string;
  due: Due;
}

/**
 * Schedules an event. The same event for the same entity and moment is only
 * ever stored once, so scheduling is safe to repeat.
 */
export async function scheduleEvent(tx: Transaction, event: NewScheduledEvent): Promise<void> {
  const gameTime = 'gameTime' in event.due ? new Date(event.due.gameTime) : null;
  const realTime = 'realTime' in event.due ? new Date(event.due.realTime) : null;
  const moment = gameTime ? gameTime.toISOString() : `real:${realTime!.toISOString()}`;
  await tx
    .insert(scheduledEvents)
    .values({
      worldId: event.worldId,
      eventType: event.type,
      entityType: event.entityType,
      entityId: event.entityId,
      dueGameTime: gameTime,
      dueRealTime: realTime,
      idempotencyKey: `${event.type}:${event.entityId}:${moment}`,
    })
    .onConflictDoNothing({ target: scheduledEvents.idempotencyKey });
}
