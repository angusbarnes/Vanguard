import { z } from 'zod';

/** What orders are paid from (spec 8.8, 9.8). */

/** Lets the game find what to pay from: the fullest first, then the next. */
export const AUTOMATIC = 'automatic';
export const MAIN_INVENTORY = 'main';

/** Where the goods for construction, repairs and research come from: every store, or one. */
export const goodsSourceSchema = z.union([
  z.literal(AUTOMATIC),
  z.literal(MAIN_INVENTORY),
  /** A warehouse. */
  z.string().uuid(),
]);

/** The body of the request, and the answer to it. */
export const goodsSourceChoiceSchema = z.object({ goodsFrom: goodsSourceSchema });

export type GoodsSource = z.infer<typeof goodsSourceSchema>;
export type GoodsSourceChoice = z.infer<typeof goodsSourceChoiceSchema>;
