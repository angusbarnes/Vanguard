import { boolean, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';
import { assetAccounts } from './assets';
import { players } from './players';
import { worlds } from './world';

/**
 * What the orders of a player are paid from (spec 8.8, 9.8, 18.15). A player
 * without a row pays from the chosen account, and with goods from any store.
 */
export const payingChoices = pgTable(
  'paying_choices',
  {
    worldId: uuid('world_id')
      .notNull()
      .references(() => worlds.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    /** Coins come from every account, the fullest first, and not from the one chosen last. */
    anyAccount: boolean('any_account').notNull().default(false),
    /** The one store that goods come from. Null for every store, the fullest first. */
    goodsAccountId: uuid('goods_account_id').references(() => assetAccounts.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [primaryKey({ columns: [t.worldId, t.playerId] })],
);

export type PayingChoiceRow = typeof payingChoices.$inferSelect;
