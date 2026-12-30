import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { buildings } from './buildings';

/**
 * Production jobs (spec 18.7): a building turning inputs into outputs. Covers
 * both manufacturing and recruitment. Timestamps are game time, except
 * `created_at`.
 */

export const jobStatusEnum = pgEnum('job_status', [
  'in_progress',
  'completed',
  // The building was destroyed first.
  'lost',
]);

export const productionJobs = pgTable(
  'production_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    buildingId: uuid('building_id')
      .notNull()
      .references(() => buildings.id, { onDelete: 'cascade' }),
    /** Recipe definition id. */
    recipeId: text('recipe_id').notNull(),
    quantity: integer('quantity').notNull(),
    /** What the whole batch delivers, fixed at the start so later recipe edits do not affect it. */
    outputs: jsonb('outputs').$type<Record<string, number>>().notNull(),
    status: jobStatusEnum('status').notNull().default('in_progress'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    completesAt: timestamp('completes_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One job at a time per building.
    uniqueIndex('production_jobs_one_in_progress')
      .on(t.buildingId)
      .where(sql`${t.status} = 'in_progress'`),
    index('production_jobs_building_idx').on(t.buildingId),
    check('production_jobs_quantity_positive', sql`${t.quantity} > 0`),
  ],
);

export type ProductionJobRow = typeof productionJobs.$inferSelect;
