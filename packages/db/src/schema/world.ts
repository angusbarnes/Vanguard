import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * World tables (spec 18.2).
 *
 * Terrain, resource and grade ids are stored as text keys into the data
 * definitions in @vanguard/shared (definitions live in code, not tables).
 * They are validated by the game engine on import. In milestone 3,
 * `resource_id` becomes the key of a fungible asset definition.
 */

export const worlds = pgTable('worlds', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Stable machine key, e.g. "alpha-world". Used to find the map source and in admin tools. */
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  /** Per-world settings (e.g. source map file, generator seed). Balance values live in game config. */
  configuration: jsonb('configuration').$type<Record<string, unknown>>().notNull().default({}),
  /** Game time up to which armies, battles and sieges have been simulated. */
  militaryUpdatedAt: timestamp('military_updated_at', { withTimezone: true }),
  /** When the next hourly collection is due, in game time (spec 8.3). Set when the world is prepared. */
  nextCollectionAt: timestamp('next_collection_at', { withTimezone: true }),
  /** When the next daily tariff is due, in real time (spec 9.8). */
  nextTariffAt: timestamp('next_tariff_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const worldTiles = pgTable(
  'world_tiles',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    terrainId: text('terrain_id').notNull(),
  },
  (t) => [
    unique('world_tiles_world_xy_unique').on(t.worldId, t.x, t.y),
    check('world_tiles_xy_non_negative', sql`${t.x} >= 0 and ${t.y} >= 0`),
  ],
);

export const tileResourceDeposits = pgTable(
  'tile_resource_deposits',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    tileId: bigint('tile_id', { mode: 'number' })
      .notNull()
      .references(() => worldTiles.id, { onDelete: 'cascade' }),
    resourceId: text('resource_id').notNull(),
    abundanceGradeId: text('abundance_grade_id').notNull(),
    /** Unused in the MVP (no depletion, spec 6.3). */
    remainingQuantity: bigint('remaining_quantity', { mode: 'number' }),
  },
  (t) => [
    unique('tile_resource_deposits_tile_resource_unique').on(t.tileId, t.resourceId),
    index('tile_resource_deposits_tile_id_idx').on(t.tileId),
  ],
);

export type WorldRow = typeof worlds.$inferSelect;
export type WorldTileRow = typeof worldTiles.$inferSelect;
export type TileResourceDepositRow = typeof tileResourceDeposits.$inferSelect;
