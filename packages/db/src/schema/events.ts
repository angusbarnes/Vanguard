import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { worlds } from './world';

/** Database-backed scheduler (spec 18.9, 19). */

export const scheduledEventStatusEnum = pgEnum('scheduled_event_status', [
  'pending',
  'processed',
  'failed',
]);

export const scheduledEvents = pgTable(
  'scheduled_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    dueGameTime: timestamp('due_game_time', { withTimezone: true }).notNull(),
    status: scheduledEventStatusEnum('status').notNull().default('pending'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** Prevents the same event being scheduled twice. */
    idempotencyKey: text('idempotency_key').notNull().unique(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    /** Real time before which a failed attempt is not retried. */
    retryAt: timestamp('retry_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    index('scheduled_events_status_due_idx').on(t.status, t.dueGameTime),
    index('scheduled_events_entity_idx').on(t.entityType, t.entityId),
  ],
);

export type ScheduledEventRow = typeof scheduledEvents.$inferSelect;
