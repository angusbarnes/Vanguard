import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { players } from './players';
import { worlds } from './world';

/**
 * Research projects a player has started (spec 18.7). Progress follows from
 * the player's universities and the time they have worked. It is only stored
 * when one of them stops or starts again. Timestamps are game time, except
 * `created_at`.
 */

export const researchStatusEnum = pgEnum('research_status', [
  'in_progress',
  'completed',
  'queued',
]);

export const playerResearch = pgTable(
  'player_research',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    /** Research definition id. */
    researchId: text('research_id').notNull(),
    status: researchStatusEnum('status').notNull().default('in_progress'),
    /** For one that waits behind the project in progress: 1 is the next. */
    queuePosition: integer('queue_position'),
    /** When work on it began; for one that waits, when it was ordered. */
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    /** Progress made before `counted_from`, in the engine's fine unit. */
    bankedProgress: bigint('banked_progress', { mode: 'number' }).notNull().default(0),
    /** The universities' work counts from this moment. */
    countedFrom: timestamp('counted_from', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('player_research_once').on(t.worldId, t.playerId, t.researchId),
    // One project at a time per player (spec 11.1).
    uniqueIndex('player_research_one_in_progress')
      .on(t.worldId, t.playerId)
      .where(sql`${t.status} = 'in_progress'`),
    check(
      'player_research_completed_has_time',
      sql`(${t.status} = 'completed') = (${t.completedAt} is not null)`,
    ),
  ],
);

export type PlayerResearchRow = typeof playerResearch.$inferSelect;
