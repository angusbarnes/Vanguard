import { z } from 'zod';
import { AUTOMATIC } from './paying';

/**
 * Money and accounts API contracts (spec 9.8, 20.13). What costs money
 * is paid from the account the player chose last, or from all of them.
 */

export const bankAccountSchema = z.object({
  id: z.string().uuid(),
  /** The bank it is in; null for the account that every player has. */
  building: z
    .object({
      id: z.string().uuid(),
      name: z.string().nullable(),
      x: z.number().int(),
      y: z.number().int(),
    })
    .nullable(),
  balance: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  /** The bank is damaged or under attack: nothing goes in or out. */
  frozen: z.boolean(),
  /** Whether orders can be paid from it: only the chosen one, or all of them if `automatic`. */
  paying: z.boolean(),
});

export const bankResponseSchema = z.object({
  /**
   * In the order in which they are paid into: the chosen one (unless `automatic`),
   * then the player's own, then the banks, the oldest first.
   */
  accounts: z.array(bankAccountSchema),
  /** Orders are paid from the fullest account, and then from the next. */
  automatic: z.boolean(),
  tariff: z.object({
    /** What the server takes of everything that a player has, each real day. */
    percent: z.number(),
    /** Real time. */
    nextAt: z.string(),
  }),
});

export const choosePayingAccountRequestSchema = z.object({
  accountId: z.union([z.literal(AUTOMATIC), z.string().uuid()]),
});

export const bankTransferRequestSchema = z.object({
  fromId: z.string().uuid(),
  toId: z.string().uuid(),
  amount: z.number().int().positive().max(1_000_000_000_000),
});

/** What the admin page shows about money (spec 22.6). */
export const economyResponseSchema = z.object({
  /** All coins that players have, offers included. */
  supply: z.number().int(),
  players: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      accounts: z.number().int(),
      inOffers: z.number().int(),
    }),
  ),
  /**
   * What the market pays for a commodity now, compared to its base price, on
   * average over all of them. 100 is the base price.
   */
  priceIndex: z.number(),
  /** What the server has taken, and holds (spec 9.9). */
  treasury: z.object({
    coins: z.number().int(),
    /** Of all that ever went in. */
    tariffs: z.number().int(),
    marketTax: z.number().int(),
  }),
  /** Real days (UTC), the latest first. */
  days: z.array(
    z.object({
      date: z.string(),
      created: z.number().int(),
      destroyed: z.number().int(),
      /** What went to the server. */
      tariff: z.number().int(),
      marketTax: z.number().int(),
      /** What commodities really went for that day, as in `priceIndex`; null without an order. */
      priceIndex: z.number().nullable(),
    }),
  ),
});

export type BankAccount = z.infer<typeof bankAccountSchema>;
export type BankResponse = z.infer<typeof bankResponseSchema>;
export type BankTransferRequest = z.infer<typeof bankTransferRequestSchema>;
export type EconomyResponse = z.infer<typeof economyResponseSchema>;
