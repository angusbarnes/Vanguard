import type { ResourceDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * Prices on the commodities market (spec 10.6). The market has no stock of its
 * own: it only sells what players have sold to it. The more it has of
 * something, the less it pays:
 *
 *   price(stock) = base × (floor + (1 − floor) × depth / (depth + stock))
 *
 * An order is charged the area under this curve, as if it were traded one
 * piece at a time, so that splitting it changes nothing. Rounding and the
 * spread are always in favour of the market: nobody can earn anything by
 * buying and selling the same goods.
 */

type Market = NonNullable<ResourceDefinition['market']>;
type Terms = DefinitionRegistry['config']['market'];

/** Guards whole amounts against rounding errors in the logarithm. */
const EPSILON = 1e-6;

/** What the market pays for one more, with this much in stock. */
export const marketPrice = (
  { basePrice, depth }: Market,
  { priceFloor }: Terms,
  stock: number,
): number => basePrice * (priceFloor + ((1 - priceFloor) * depth) / (depth + stock));

/** The area under the price curve from an empty stock up to this one. */
const areaUpTo = ({ basePrice, depth }: Market, { priceFloor }: Terms, stock: number): number =>
  basePrice * (priceFloor * stock + (1 - priceFloor) * depth * Math.log1p(stock / depth));

/** What a player gets for selling this much to the market. */
export const saleProceeds = (
  market: Market,
  terms: Terms,
  stock: number,
  quantity: number,
): number =>
  Math.floor(areaUpTo(market, terms, stock + quantity) - areaUpTo(market, terms, stock) + EPSILON);

/** What a player pays for buying this much, which must not be more than the stock. */
export const purchaseCost = (
  market: Market,
  terms: Terms,
  stock: number,
  quantity: number,
): number => {
  if (quantity > stock) throw new RangeError('The market does not have that much');
  const area = areaUpTo(market, terms, stock) - areaUpTo(market, terms, stock - quantity);
  return Math.ceil(area * (1 + terms.spread) - EPSILON);
};

/** Everything that the market trades in. */
export const commoditiesOf = (
  registry: DefinitionRegistry,
): (ResourceDefinition & { market: Market })[] =>
  [...registry.resources.values()].flatMap((r) => (r.market ? [{ ...r, market: r.market }] : []));
