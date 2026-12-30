import { sql } from 'drizzle-orm';
import {
  check,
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
 * Research projects a player has started (spec 18.7). Progress is not stored:
 * it follows from the start time and the player's universities. Timestamps are
 * game time, except `created_at`.
 */

export const researchStatusEnum = pgEnum('research_status', ['in_progress', 'completed']);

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
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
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
