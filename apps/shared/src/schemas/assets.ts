import { z } from 'zod';
import { definitionIdSchema } from './definitions';
import { goodsSourceSchema } from './paying';

/** Asset API contracts (spec 20.4). */

export const assetClassSchema = z.enum(['fungible', 'unique']);
export const accountTypeSchema = z.enum([
  'PLAYER',
  'BANK',
  'BUILDING',
  'ARMY',
  'ESCROW',
  'CONVOY',
  'MARKET',
  'SYSTEM',
]);

/** Quantity held per fungible asset id. Assets that were never held may be missing. */
export const assetBalancesSchema = z.record(z.string(), z.number().int().nonnegative());

export const uniqueAssetSchema = z.object({
  instanceId: z.string().uuid(),
  assetId: z.string(),
  /** What makes this one unique; its shape depends on the kind of asset. */
  properties: z.record(z.string(), z.unknown()),
  /** The warehouse it is kept in; null for the main inventory. */
  buildingId: z.string().uuid().nullable(),
});

/**
 * The story a trophy tells (spec 14.7). A copy rather than a reference, so that
 * it stays true whoever owns the trophy and whatever becomes of the record.
 */
export const trophyPropertiesSchema = z.object({
  battleId: z.string().uuid(),
  battleName: z.string(),
  /** In tiles. */
  location: z.object({ x: z.number(), y: z.number() }),
  /** Game time. */
  wonAt: z.string(),
  summary: z.string(),
});

export const playerAssetsResponseSchema = z.object({
  accountId: z.string().uuid(),
  balances: assetBalancesSchema,
  uniqueAssets: z.array(uniqueAssetSchema),
  /** What the player has chosen to pay orders from. */
  goodsFrom: goodsSourceSchema,
});

export const accountResponseSchema = z.object({
  id: z.string().uuid(),
  type: accountTypeSchema,
  balances: assetBalancesSchema,
});

/** One transaction as it affected the player's main inventory and accounts. */
export const ledgerTransactionSchema = z.object({
  id: z.number().int(),
  type: z.string(),
  description: z.string(),
  gameTime: z.string(),
  /** Signed net change per asset id; unique assets count as +1 / -1. */
  changes: z.record(z.string(), z.number().int()),
});

export const transactionsQuerySchema = z.object({
  /** Return transactions older than this id. */
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const transactionsResponseSchema = z.object({
  transactions: z.array(ledgerTransactionSchema),
  /** Pass as `cursor` to load the next page; null on the last page. */
  nextCursor: z.number().int().nullable(),
});

/** What a player got and lost on a real day, wherever it was. */
export const goodsTotalsResponseSchema = z.object({
  days: z.array(
    z.object({
      /** UTC, as YYYY-MM-DD. */
      date: z.string(),
      flows: z.array(
        z.object({
          /** The type of the transactions. */
          type: z.string(),
          assetId: z.string(),
          gained: z.number().int(),
          lost: z.number().int(),
        }),
      ),
    }),
  ),
});

export const adjustAssetsRequestSchema = z.object({
  playerId: z.string().uuid(),
  /** Signed quantity per asset id. */
  assets: z
    .record(
      definitionIdSchema,
      z
        .number()
        .int()
        .refine((n) => n !== 0, 'Must not be zero'),
    )
    .refine((a) => Object.keys(a).length > 0, 'Provide at least one asset'),
  reason: z.string().trim().min(3, 'A reason is required'),
});

export type AssetClass = z.infer<typeof assetClassSchema>;
export type AccountType = z.infer<typeof accountTypeSchema>;
export type AssetBalances = z.infer<typeof assetBalancesSchema>;
export type UniqueAsset = z.infer<typeof uniqueAssetSchema>;
export type TrophyProperties = z.infer<typeof trophyPropertiesSchema>;
export type PlayerAssetsResponse = z.infer<typeof playerAssetsResponseSchema>;
export type AccountResponse = z.infer<typeof accountResponseSchema>;
export type LedgerTransaction = z.infer<typeof ledgerTransactionSchema>;
export type TransactionsResponse = z.infer<typeof transactionsResponseSchema>;
export type GoodsTotalsResponse = z.infer<typeof goodsTotalsResponseSchema>;
export type AdjustAssetsRequest = z.infer<typeof adjustAssetsRequestSchema>;
