import { bigint, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { players } from './players';
import { worlds } from './world';

/**
 * Every change an admin has made to the settings of a world (spec 22.5). Only
 * added to, so it is the audit record as well: the latest row of a key counts.
 */
export const worldSettingChanges = pgTable(
  'world_setting_changes',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    changedBy: uuid('changed_by')
      .notNull()
      .references(() => players.id),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('world_setting_changes_world_idx').on(t.worldId, t.key, t.id)],
);
