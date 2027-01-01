import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  numeric,
  pgTable,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { worlds } from './world';

/**
 * One virtual clock per world (spec 5.1). Current game time is derived from
 * the anchors by the game engine; it is never stored as a ticking value.
 *
 * Convention for all tables: `created_at`, `updated_at`, `processed_at` and
 * `retry_at` hold real time, as do the timers that follow real time (spec 5.6),
 * each marked where it is defined. Every other timestamp on a game table is
 * game time.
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

/**
 * Every setting the clock has had (spec 5.5): what game time it was at the real
 * time of each change, beginning with the start of the world. Only added to.
 */
export const gameClockPoints = pgTable(
  'game_clock_points',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    realTime: timestamp('real_time', { withTimezone: true }).notNull(),
    gameTime: timestamp('game_time', { withTimezone: true }).notNull(),
  },
  (t) => [index('game_clock_points_world_idx').on(t.worldId, t.id)],
);

export type GameClockRow = typeof gameClocks.$inferSelect;
