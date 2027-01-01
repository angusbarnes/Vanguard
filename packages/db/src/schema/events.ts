import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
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
    /** An event is due at a moment of one of the two clocks (spec 5.6), never both. */
    dueGameTime: timestamp('due_game_time', { withTimezone: true }),
    dueRealTime: timestamp('due_real_time', { withTimezone: true }),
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
    index('scheduled_events_real_due_idx').on(t.status, t.dueRealTime),
    index('scheduled_events_entity_idx').on(t.entityType, t.entityId),
    check(
      'scheduled_events_one_due_time',
      sql`(${t.dueGameTime} is null) <> (${t.dueRealTime} is null)`,
    ),
  ],
);

export type ScheduledEventRow = typeof scheduledEvents.$inferSelect;
