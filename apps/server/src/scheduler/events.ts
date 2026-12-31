import { scheduledEvents, type Transaction } from '@vanguard/db';

/** Scheduled game events (spec 18.9). Due times are game time. */
export type ScheduledEventType =
  | 'BUILDING_CONSTRUCTION_COMPLETE'
  | 'BUILDING_REPAIR_COMPLETE'
  | 'AUTO_COLLECTION'
  | 'OFFLINE_COLLECTION'
  | 'MANUFACTURING_COMPLETE'
  | 'RESEARCH_COMPLETE'
  | 'ARMY_ARRIVAL'
  | 'MILITARY_UPDATE'
  | 'TRADE_EXPIRY';

export interface NewScheduledEvent {
  worldId: string;
  type: ScheduledEventType;
  entityType:
    'building' | 'world' | 'production_job' | 'player_research' | 'army' | 'player' | 'trade_offer';
  entityId: string;
  /** Game time, ms. */
  dueGameTime: number;
}

/**
 * Schedules an event. The same event for the same entity and moment is only
 * ever stored once, so scheduling is safe to repeat.
 */
export async function scheduleEvent(tx: Transaction, event: NewScheduledEvent): Promise<void> {
  const due = new Date(event.dueGameTime);
  await tx
    .insert(scheduledEvents)
    .values({
      worldId: event.worldId,
      eventType: event.type,
      entityType: event.entityType,
      entityId: event.entityId,
      dueGameTime: due,
      idempotencyKey: `${event.type}:${event.entityId}:${due.toISOString()}`,
    })
    .onConflictDoNothing({ target: scheduledEvents.idempotencyKey });
}
