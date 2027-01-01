import { sql } from 'drizzle-orm';
import { index, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { assetAccounts } from './assets';
import { buildings } from './buildings';
import { players } from './players';
import { worlds } from './world';

/**
 * Accounts for money (spec 9.8). Each belongs to one player. The one without a
 * bank is their own, which nobody can raid. Balances are in `asset_balances`,
 * like all others.
 *
 * The player is not necessarily the owner of the bank: one building can have
 * accounts of several players, although for now only its owner opens one.
 */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    accountId: uuid('account_id')
      .primaryKey()
      .references(() => assetAccounts.id, { onDelete: 'cascade' }),
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    /** Null for the account that every player has. */
    bankBuildingId: uuid('bank_building_id').references(() => buildings.id, {
      onDelete: 'cascade',
    }),
    /** When the player last chose to pay from it, in real time. The latest one counts. */
    chosenAt: timestamp('chosen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Real time. The bank was destroyed or has another owner; the ledger still refers to this. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('bank_accounts_player_idx').on(t.worldId, t.playerId),
    uniqueIndex('bank_accounts_one_default')
      .on(t.worldId, t.playerId)
      .where(sql`${t.bankBuildingId} is null`),
    uniqueIndex('bank_accounts_one_per_bank')
      .on(t.bankBuildingId, t.playerId)
      .where(sql`${t.closedAt} is null`),
  ],
);

export type BankAccountRow = typeof bankAccounts.$inferSelect;
