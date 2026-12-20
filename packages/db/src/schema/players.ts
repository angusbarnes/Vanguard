import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Player tables (spec 18.1).
 *
 * Timestamps here are real-world (wall-clock) times: account and session
 * lifecycles are administrative, not game rules, so they intentionally do not
 * use game-clock time (spec 5.1).
 */

export const playerRoleEnum = pgEnum('player_role', ['player', 'admin']);
export const playerStatusEnum = pgEnum('player_status', ['active', 'suspended']);

export const players = pgTable(
  'players',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull(),
    /** Optional; not collected at registration for the MVP. */
    email: text('email'),
    /**
     * Self-describing encoded password: `<scheme>$<data>`, e.g. `plain$hunter2`
     * or `scrypt$<salt>$<hash>`. The scheme prefix lets us move from plain text
     * (development only) to hashing without a schema change.
     */
    passwordHash: text('password_hash').notNull(),
    role: playerRoleEnum('role').notNull().default('player'),
    status: playerStatusEnum('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  },
  (t) => [
    // Usernames are unique case-insensitively ("Bob" and "bob" are the same player).
    uniqueIndex('players_username_lower_unique').on(sql`lower(${t.username})`),
  ],
);

export const playerSettings = pgTable('player_settings', {
  playerId: uuid('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
});

/**
 * Server-managed sessions (spec 20.1). The cookie holds a random token; only
 * its SHA-256 digest is stored, so a leaked database cannot be replayed as
 * live sessions.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    ipAddress: text('ip_address'),
  },
  (t) => [
    index('sessions_player_id_idx').on(t.playerId),
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
);

export type PlayerRow = typeof players.$inferSelect;
export type NewPlayerRow = typeof players.$inferInsert;
export type PlayerSettingsRow = typeof playerSettings.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
