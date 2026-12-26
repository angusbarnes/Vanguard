import { sql } from 'drizzle-orm';
import { boolean, check, numeric, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { worlds } from './world';

/**
 * One virtual clock per world (spec 5.1). Current game time is derived from
 * the anchors by the game engine; it is never stored as a ticking value.
 *
 * Convention for all tables: `created_at`, `updated_at` and `processed_at`
 * hold real time. Every other timestamp on a game table is game time.
 */
export const gameClocks = pgTable(
  'game_clocks',
  {
    worldId: uuid('world_id')
      .primaryKey()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    anchorRealTime: timestamp('anchor_real_time', { withTimezone: true }).notNull(),
    anchorGameTime: timestamp('anchor_game_time', { withTimezone: true }).notNull(),
    speedMultiplier: numeric('speed_multiplier', { precision: 10, scale: 4, mode: 'number' })
      .notNull()
      .default(1),
    paused: boolean('paused').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('game_clocks_speed_positive', sql`${t.speedMultiplier} > 0`)],
);

export type GameClockRow = typeof gameClocks.$inferSelect;
