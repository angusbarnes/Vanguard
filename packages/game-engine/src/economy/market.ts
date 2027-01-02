import type { ResourceDefinition } from '@vanguard/shared';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';
import { gaussian } from '../world/random';

/**
 * Prices on the commodities market (spec 10.6):
 *
 *   price = base price × drift × pressure(what players have sold and bought)
 *
 * - The **drift** is the rest of the world. It changes at random in steps of a
 *   few real minutes, with trends, and is pulled back to the normal price.
 * - The **pressure** is the players. Each order moves it at once, along a curve,
 *   and is slowly forgotten. An order is charged the area under this curve, as if
 *   it were traded one piece at a time, so that splitting it changes nothing.
 *
 * Without orders, both together move a price by no more than `maxStepPercent` in
 * a step, and every spread is larger than that. So nobody earns anything by
 * buying and selling the same goods within a step, unless others trade as well.
 */

export type Commodity = NonNullable<ResourceDefinition['market']>;
type Terms = DefinitionRegistry['config']['market'];

/** What makes up the price of a commodity at a moment. */
export interface PriceState {
  /** The price compared to the base price without the players, as a logarithm. */
  drift: number;
  /** How much the drift changes in each step at the moment, besides the noise. */
  trend: number;
  /** What players sold more than they bought, as far as it is not forgotten. Negative if they bought more. */
  pressure: number;
}

/** Guards whole amounts against rounding errors in the logarithm. */
const EPSILON = 1e-6;

/** Only falls towards the floor, but rises without limit: 1 is the price without any orders. */
const pressureFactor = ({ depth }: Commodity, { priceFloor }: Terms, pressure: number): number =>
  pressure >= 0
    ? priceFloor + ((1 - priceFloor) * depth) / (depth + pressure)
    : 1 - ((1 - priceFloor) * pressure) / depth;

/** The pressure at which `pressureFactor` has this value. */
const pressureAt = ({ depth }: Commodity, { priceFloor }: Terms, factor: number): number =>
  factor <= 1
    ? depth * ((1 - priceFloor) / (factor - priceFloor) - 1)
    : ((1 - factor) * depth) / (1 - priceFloor);

/** The area under `pressureFactor` from no pressure up to this one. */
const areaUpTo = ({ depth }: Commodity, { priceFloor }: Terms, pressure: number): number =>
  pressure >= 0
    ? priceFloor * pressure + (1 - priceFloor) * depth * Math.log1p(pressure / depth)
    : pressure - ((1 - priceFloor) * pressure ** 2) / (2 * depth);

/** What the market pays for one more. It asks this and the spread. */
export const marketPrice = (
  market: Commodity,
  terms: Terms,
  { drift, pressure }: Pick<PriceState, 'drift' | 'pressure'>,
): number => market.basePrice * Math.exp(drift) * pressureFactor(market, terms, pressure);

/** The drift at which the market pays this price, whatever players have done to it. */
export const driftAtPrice = (
  market: Commodity,
  terms: Terms,
  pressure: number,
  price: number,
): number => Math.log(price / (market.basePrice * pressureFactor(market, terms, pressure)));

/** What a player gets for selling this much to the market. */
export const saleProceeds = (
  market: Commodity,
  terms: Terms,
  { drift, pressure }: Pick<PriceState, 'drift' | 'pressure'>,
  quantity: number,
): number => {
  const area = areaUpTo(market, terms, pressure + quantity) - areaUpTo(market, terms, pressure);
  return Math.floor(market.basePrice * Math.exp(drift) * area + EPSILON);
};

/** What a player pays for buying this much. */
export const purchaseCost = (
  market: Commodity,
  terms: Terms,
  { drift, pressure }: Pick<PriceState, 'drift' | 'pressure'>,
  quantity: number,
  spread: number,
): number => {
  const area = areaUpTo(market, terms, pressure) - areaUpTo(market, terms, pressure - quantity);
  return Math.ceil(market.basePrice * Math.exp(drift) * area * (1 + spread) - EPSILON);
};

/** What the server takes of an order that comes to this many coins: rounded up. */
export const marketTax = (coins: number, percent: number): number =>
  Math.max(0, Math.ceil((coins * percent) / 100 - EPSILON));

export type Quote =
  | {
      ok: true;
      /** What the goods go for. */
      coins: number;
      tax: number;
      /** What the player pays with the tax, or gets without it. */
      total: number;
      /** The state of the price afterwards. */
      pressure: number;
    }
  | { ok: false; code: 'WORTH_NOTHING' | 'MARKET_SOLD_OUT' }
  | { ok: false; code: 'PRICE_CHANGED'; total: number };

/** What an order comes to, and what it does to the price (spec 10.6). */
export function quoteOrder(
  market: Commodity,
  terms: Terms,
  price: Pick<PriceState, 'drift' | 'pressure'> & { spread: number | null },
  order: {
    side: 'buy' | 'sell';
    quantity: number;
    /** The least that a seller wants to get, or the most that a buyer pays, tax included. */
    limit?: number | undefined;
    taxPercent?: number | undefined;
  },
  stock: number,
): Quote {
  const { side, quantity, limit, taxPercent = 0 } = order;
  if (side === 'sell') {
    const coins = saleProceeds(market, terms, price, quantity);
    const tax = marketTax(coins, taxPercent);
    const total = coins - tax;
    if (total <= 0) return { ok: false, code: 'WORTH_NOTHING' };
    if (limit !== undefined && total < limit) return { ok: false, code: 'PRICE_CHANGED', total };
    return { ok: true, coins, tax, total, pressure: price.pressure + quantity };
  }
  if (quantity > stock) return { ok: false, code: 'MARKET_SOLD_OUT' };
  const coins = purchaseCost(market, terms, price, quantity, price.spread ?? market.spread);
  const tax = marketTax(coins, taxPercent);
  const total = coins + tax;
  if (limit !== undefined && total > limit) return { ok: false, code: 'PRICE_CHANGED', total };
  return { ok: true, coins, tax, total, pressure: price.pressure - quantity };
}

/** The normal price at this moment of the real year compared to the base price, as a logarithm. */
export function seasonalDrift({ season }: Commodity, at: number): number {
  if (!season) return 0;
  const date = new Date(at);
  const month = date.getUTCMonth() + (date.getUTCDate() - 1) / 31;
  const fromPeak = (month - (season.peakMonth - 0.5)) / 12;
  return Math.log1p(season.amplitude * Math.cos(2 * Math.PI * fromPeak));
}

/** What is left of something after a step, if half of it is gone after this many hours. */
const keptPerStep = ({ stepMinutes }: Terms, halfLifeHours: number): number =>
  2 ** (-(stepMinutes * MINUTE_MS) / (halfLifeHours * HOUR_MS));

/**
 * The noise of a single step, such that a day of noise and trends together moves
 * the price by `volatility`. A trend keeps its direction for many steps, so it
 * adds much more to a day than its size in one step suggests.
 */
function noisePerStep({ volatility }: Commodity, terms: Terms): number {
  const steps = DAY_MS / (terms.stepMinutes * MINUTE_MS);
  const kept = keptPerStep(terms, terms.trend.halfLifeHours);
  const memory = 1 / (1 - kept);
  const trendShare =
    2 * terms.trend.strength ** 2 * memory * (steps - memory * (1 - kept ** steps));
  return volatility / Math.sqrt(steps + trendShare);
}

/** What can be set from outside for a step. */
export interface StepOptions {
  /** Real time of the step: the season depends on it. */
  at: number;
  /** Null for a market that only goes back to its normal price. */
  random: (() => number) | null;
  /** Where an admin wants the drift to go, instead of to the normal price. */
  target: number | null;
}

/** The price one step later, if nobody trades. */
export function stepPrice(
  market: Commodity,
  terms: Terms,
  state: PriceState,
  { at, random, target }: StepOptions,
): PriceState {
  const limit = Math.log1p(terms.maxStepPercent / 100);
  const clamp = (n: number, from: number, to: number) => Math.min(to, Math.max(from, n));

  const aim = target ?? seasonalDrift(market, at);
  const halfLife = target === null ? market.reversionDays * 24 : terms.targetHalfLifeHours;
  const pull = (1 - keptPerStep(terms, halfLife)) * (aim - state.drift);
  let trend = 0;
  let noise = 0;
  if (random) {
    const size = noisePerStep(market, terms);
    const kept = keptPerStep(terms, terms.trend.halfLifeHours);
    const turn = terms.trend.strength * size * Math.sqrt(1 - kept ** 2);
    trend = kept * state.trend + turn * gaussian(random);
    noise = size * gaussian(random);
  }
  const moved = clamp(pull + trend + noise, -limit, limit);

  // The players' part is forgotten in what room is left. If the drift had to
  // give way instead, it would lean to one side for as long as that takes.
  const now = Math.log(pressureFactor(market, terms, state.pressure));
  const pressure = state.pressure * keptPerStep(terms, terms.pressureHalfLifeHours);
  const wanted = Math.log(pressureFactor(market, terms, pressure)) - now;
  const faded = clamp(wanted, -limit - moved, limit - moved);
  return {
    drift: state.drift + moved,
    trend,
    pressure: faded === wanted ? pressure : pressureAt(market, terms, Math.exp(now + faded)),
  };
}

/** How much the market has if left alone: merchants fill it up to here. */
export const normalStock = ({ depth }: Commodity, { merchants }: Terms): number =>
  Math.floor(depth * merchants.stockShare);

/** What merchants bring in this many real hours to a market with this much in stock. */
export function merchantDelivery(
  market: Commodity,
  terms: Terms,
  stock: number,
  hours: number,
): number {
  const normal = normalStock(market, terms);
  const perHour = Math.ceil((normal * terms.merchants.percentPerHour) / 100);
  return Math.max(0, Math.min(normal - stock, perHour * hours));
}

/** Everything that the market trades in. */
export const commoditiesOf = (
  registry: DefinitionRegistry,
): (ResourceDefinition & { market: Commodity })[] =>
  [...registry.resources.values()].flatMap((r) => (r.market ? [{ ...r, market: r.market }] : []));
