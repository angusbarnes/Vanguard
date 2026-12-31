import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { commoditiesOf, marketPrice, purchaseCost, saleProceeds } from './market';

const registry = loadDefaultDefinitions();
const terms = { currency: 'coins', priceFloor: 0.1, spread: 0.05 };
const market = { basePrice: 10, depth: 1000 };

describe('the price', () => {
  it('starts at the base price and falls towards the floor as the stock grows', () => {
    expect(marketPrice(market, terms, 0)).toBe(10);
    expect(marketPrice(market, terms, 1000)).toBeCloseTo(5.5);
    expect(marketPrice(market, terms, 1e9)).toBeCloseTo(1);
  });

  it('comes back when the goods are bought', () => {
    const after = marketPrice(market, terms, 500);
    expect(marketPrice(market, terms, 800)).toBeLessThan(after);
    expect(marketPrice(market, terms, 800 - 300)).toBe(after);
  });
});

describe('an order', () => {
  it('costs the same in parts as at once, apart from rounding', () => {
    const whole = saleProceeds(market, terms, 200, 1000);
    let parts = 0;
    for (let i = 0; i < 10; i++) parts += saleProceeds(market, terms, 200 + i * 100, 100);
    expect(parts).toBeLessThanOrEqual(whole);
    expect(whole - parts).toBeLessThanOrEqual(10);
  });

  it('never earns anything by going back and forth', () => {
    for (const { market: m } of commoditiesOf(registry)) {
      for (const stock of [0, 1, 777, 100_000]) {
        for (const n of [1, 13, 5000]) {
          const got = saleProceeds(m, registry.config.market, stock, n);
          const paid = purchaseCost(m, registry.config.market, stock + n, n);
          expect(paid).toBeGreaterThanOrEqual(got);
        }
      }
    }
  });

  it('cannot buy what nobody has sold', () => {
    expect(() => purchaseCost(market, terms, 99, 100)).toThrow(RangeError);
  });
});

it('trades raw goods only, and not in what it pays with', () => {
  const ids = commoditiesOf(registry).map((r) => r.id);
  expect(ids).toContain('gold');
  expect(ids).not.toContain('food');
  expect(registry.items.has(registry.config.market.currency)).toBe(true);
});
