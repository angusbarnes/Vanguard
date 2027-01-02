import { describe, expect, it } from 'vitest';
import { DAY_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { createRandom } from '../world/random';
import {
  commoditiesOf,
  driftAtPrice,
  marketPrice,
  marketTax,
  merchantDelivery,
  normalStock,
  purchaseCost,
  quoteOrder,
  saleProceeds,
  seasonalDrift,
  stepPrice,
  type Commodity,
  type PriceState,
} from './market';

const registry = loadDefaultDefinitions();
const terms = registry.config.market;
const market: Commodity = {
  basePrice: 10,
  depth: 1000,
  spread: 0.02,
  volatility: 0.04,
  reversionDays: 10,
};
const rest: PriceState = { drift: 0, trend: 0, pressure: 0 };
const under = (pressure: number, drift = 0) => ({ ...rest, drift, pressure });
const START = Date.parse('2030-01-01T00:00:00Z');
const STEP = terms.stepMinutes * MINUTE_MS;
const STEPS_PER_DAY = DAY_MS / STEP;
const price = (state: PriceState, of = market) => marketPrice(of, terms, state);

/** The price after each step, without orders. */
function run(
  of: Commodity,
  steps: number,
  { from = rest, seed = 1 as number | null, target = null as number | null } = {},
): PriceState[] {
  const random = seed === null ? null : createRandom(seed);
  const states = [from];
  for (let i = 1; i <= steps; i++) {
    states.push(stepPrice(of, terms, states.at(-1)!, { at: START + i * STEP, random, target }));
  }
  return states;
}

describe('the price', () => {
  it('falls towards the floor as players sell, and rises as they buy', () => {
    expect(price(rest)).toBe(10);
    expect(price(under(1000))).toBeCloseTo(10 * (terms.priceFloor + (1 - terms.priceFloor) / 2));
    expect(price(under(1e9))).toBeCloseTo(10 * terms.priceFloor);
    expect(price(under(-500))).toBeGreaterThan(10);
    expect(price(under(500, Math.log(2)))).toBeCloseTo(2 * price(under(500)));
  });

  it('can be set, whatever players have done to it', () => {
    for (const pressure of [-300, 0, 4000]) {
      const drift = driftAtPrice(market, terms, pressure, 7);
      expect(price(under(pressure, drift))).toBeCloseTo(7);
    }
  });
});

describe('an order', () => {
  it('costs the same in parts as at once, apart from rounding', () => {
    const whole = saleProceeds(market, terms, under(-400), 1000);
    let parts = 0;
    for (let i = 0; i < 10; i++) parts += saleProceeds(market, terms, under(-400 + i * 100), 100);
    expect(parts).toBeLessThanOrEqual(whole);
    expect(whole - parts).toBeLessThanOrEqual(10);
  });

  it('takes the tax of the money side, rounded up, and checks the limit against the whole', () => {
    const order = { quantity: 500, taxPercent: 1 };
    const atRest = { ...rest, spread: null };
    const sale = quoteOrder(market, terms, atRest, { side: 'sell', ...order }, 0);
    const purchase = quoteOrder(market, terms, atRest, { side: 'buy', ...order }, 500);
    if (!sale.ok || !purchase.ok) throw new Error('Refused');
    expect(sale.tax).toBe(marketTax(sale.coins, 1));
    expect(sale.total).toBe(sale.coins - sale.tax);
    expect(purchase.total).toBe(purchase.coins + purchase.tax);
    expect([marketTax(0, 1), marketTax(1, 1), marketTax(200, 1), marketTax(201, 1)]).toEqual([
      0, 1, 2, 3,
    ]);
    const asked = { side: 'buy', ...order, limit: purchase.coins } as const;
    expect(quoteOrder(market, terms, atRest, asked, 500)).toMatchObject({ code: 'PRICE_CHANGED' });
  });

  it('never earns anything by going back and forth, even across the largest step', () => {
    const up = Math.log1p(terms.maxStepPercent / 100);
    for (const { market: m } of commoditiesOf(registry)) {
      for (const pressure of [-2000, -1, 0, 777, 100_000]) {
        for (const n of [1, 13, 5000]) {
          const paid = purchaseCost(m, terms, under(pressure), n, m.spread);
          const got = saleProceeds(m, terms, under(pressure - n, up), n);
          expect(got).toBeLessThanOrEqual(paid);
        }
      }
    }
  });
});

describe('without orders', () => {
  it('a price never moves more than the limit in a step, whatever it recovers from', () => {
    const limit = 1 + terms.maxStepPercent / 100 + 1e-9;
    for (const { market: m } of commoditiesOf(registry)) {
      // Wild enough to run into the limit all the time.
      for (const of of [m, { ...m, volatility: 0.5 }]) {
        for (const pressure of [-5 * m.depth, 0, 20 * m.depth]) {
          const prices = run(of, 500, { from: under(pressure) }).map((s) => price(s, of));
          for (let i = 1; i < prices.length; i++) {
            const ratio = prices[i]! / prices[i - 1]!;
            expect(Math.max(ratio, 1 / ratio)).toBeLessThanOrEqual(limit);
          }
        }
      }
    }
  });

  it('a price forgets the orders', () => {
    const halfLife = (terms.pressureHalfLifeHours / 24) * STEPS_PER_DAY;
    for (const pressure of [200, -200]) {
      const after = run(market, halfLife, { from: under(pressure), seed: null }).at(-1)!;
      expect(after.pressure).toBeCloseTo(pressure / 2);
      expect(after.drift).toBe(0);
    }
  });

  it('a price varies by about its volatility in a day, and stays around the normal one', () => {
    const states = run(market, 4000 * STEPS_PER_DAY);
    const daily = states
      .filter((_, i) => i % STEPS_PER_DAY === 0)
      .map((s) => s.drift)
      .map((d, i, all) => (i === 0 ? 0 : d - all[i - 1]!));
    const deviation = Math.sqrt(daily.reduce((sum, d) => sum + d * d, 0) / daily.length);
    expect(deviation / market.volatility).toBeGreaterThan(0.85);
    expect(deviation / market.volatility).toBeLessThan(1.15);
    const mean = states.reduce((sum, s) => sum + s.drift, 0) / states.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
  });

  it('a price goes to where an admin wants it, and back when left alone', () => {
    const target = Math.log(1.5);
    const halfLife = (terms.targetHalfLifeHours / 24) * STEPS_PER_DAY;
    const there = run(market, halfLife, { seed: null, target });
    // The limit per step holds here as well.
    expect(there.at(-1)!.drift).toBeCloseTo(target / 2, 2);
    const back = run(market, 30 * STEPS_PER_DAY, { from: there.at(-1)!, seed: null }).at(-1)!;
    expect(back.drift).toBeLessThan(target / 4);
  });
});

it('has seasons, highest in the middle of the peak month', () => {
  const crop = { ...market, season: { peakMonth: 6, amplitude: 0.1 } };
  const on = (date: string) => Math.exp(seasonalDrift(crop, Date.parse(date)));
  expect(on('2030-06-16')).toBeCloseTo(1.1, 2);
  expect(on('2030-12-16')).toBeCloseTo(0.9, 2);
  expect(on('2030-12-31')).toBeCloseTo(on('2031-01-01'), 2);
  expect(seasonalDrift(market, START)).toBe(0);
});

it('is filled up by merchants to its normal stock, and no further', () => {
  const normal = normalStock(market, terms);
  const first = merchantDelivery(market, terms, 0, 1);
  expect(first).toBeGreaterThan(0);
  expect(merchantDelivery(market, terms, 0, 2)).toBe(2 * first);
  expect(merchantDelivery(market, terms, 0, 10_000)).toBe(normal);
  expect(merchantDelivery(market, terms, normal - 1, 5)).toBe(1);
  expect(merchantDelivery(market, terms, normal * 3, 5)).toBe(0);
});

it('trades raw goods only, and not in what it pays with', () => {
  const ids = commoditiesOf(registry).map((r) => r.id);
  expect(ids).toContain('gold');
  expect(ids).not.toContain('food');
  expect(ids).not.toContain(registry.config.money.currency);
});
