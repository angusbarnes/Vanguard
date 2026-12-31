import { describe, expect, it } from 'vitest';
import { HOUR_MS, MINUTE_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { accrueProduction, produce, productionProfile, storageFullAt } from './production';

const registry = loadDefaultDefinitions();
const mine = registry.buildings.get('mine')!;
const base = { ratePerHour: 10, capacity: 120, stored: 0, lastProductionAt: 0 };

describe('production profile', () => {
  it('multiplies the base rate by abundance and efficiency; storage is 12 hours', () => {
    const iron = { resourceId: 'iron', abundanceGradeId: 'moderate' };
    expect(productionProfile(registry, mine, { deposit: iron })).toEqual({
      assetId: 'iron',
      ratePerHour: 10,
      capacity: 120,
    });
    const richGold = { resourceId: 'gold', abundanceGradeId: 'rich' };
    expect(productionProfile(registry, mine, { deposit: richGold })).toMatchObject({
      ratePerHour: 4.5,
      capacity: 54,
    });
    expect(productionProfile(registry, mine, { deposit: iron }, 1.2)?.ratePerHour).toBe(12);
  });

  it('is null for buildings that do not produce', () => {
    expect(
      productionProfile(registry, registry.buildings.get('capital')!, { deposit: null }),
    ).toBeNull();
  });
});

describe('production accrual', () => {
  it('matches the spec example: 10/hour for 3.5 hours is 35', () => {
    expect(accrueProduction({ ...base, now: 3.5 * HOUR_MS })).toEqual({
      produced: 35,
      lastProductionAt: 3.5 * HOUR_MS,
    });
  });

  it('keeps the unfinished unit as time', () => {
    const first = accrueProduction({ ...base, now: 9 * MINUTE_MS }); // one unit per 6 minutes
    expect(first).toEqual({ produced: 1, lastProductionAt: 6 * MINUTE_MS });
    const second = accrueProduction({ ...base, ...first, now: 12 * MINUTE_MS });
    expect(second).toEqual({ produced: 1, lastProductionAt: 12 * MINUTE_MS });
  });

  it('fills storage, discards the excess, and restarts from now', () => {
    expect(accrueProduction({ ...base, stored: 100, now: 50 * HOUR_MS })).toEqual({
      produced: 20,
      lastProductionAt: 50 * HOUR_MS,
    });
    expect(accrueProduction({ ...base, stored: 120, now: HOUR_MS })).toEqual({
      produced: 0,
      lastProductionAt: HOUR_MS,
    });
  });

  it('does nothing when no time has passed, or time appears to run backwards', () => {
    const at = { ...base, lastProductionAt: HOUR_MS };
    expect(accrueProduction({ ...at, now: HOUR_MS })).toEqual({
      produced: 0,
      lastProductionAt: HOUR_MS,
    });
    expect(accrueProduction({ ...at, now: 0 })).toEqual({ produced: 0, lastProductionAt: HOUR_MS });
  });

  it('never yields more from many small calculations than from one large one', () => {
    for (const ratePerHour of [1.5, 3, 4.5, 7, 10, 12.345, 24]) {
      for (const step of [1_000, 7_919, 61_001, 1_234_567]) {
        let last = 0;
        let total = 0;
        for (let now = step; now <= 100 * HOUR_MS; now += step * 7) {
          const r = accrueProduction({
            ratePerHour,
            capacity: 1e9,
            stored: total,
            lastProductionAt: last,
            now,
          });
          total += r.produced;
          last = r.lastProductionAt;
          const once = accrueProduction({
            ratePerHour,
            capacity: 1e9,
            stored: 0,
            lastProductionAt: 0,
            now,
          }).produced;
          if (total > once || total < once - 1) {
            expect.fail(`rate ${ratePerHour}, step ${step}: ${total} in pieces vs ${once} at once`);
          }
        }
      }
    }
  });
});

describe('production across completed research', () => {
  const iron = { resourceId: 'iron', abundanceGradeId: 'moderate' };
  const improved = (hours: number) => ({
    researchId: 'improved_mining', // +25%
    completedAt: Math.round(hours * HOUR_MS),
  });
  const run = (research: ReturnType<typeof improved>[], hours: number, stored = 0, from = 0) =>
    produce(registry, mine, { deposit: iron }, research, {
      stored,
      builtAt: 0,
      lastProductionAt: from,
      now: Math.round(hours * HOUR_MS),
    })!;

  it('is ordinary production without research', () => {
    expect(run([], 3.5)).toEqual({
      profile: { assetId: 'iron', ratePerHour: 10, capacity: 120 },
      ...accrueProduction({ ...base, now: 3.5 * HOUR_MS }),
      made: { iron: 35 },
    });
  });

  it('pays the old rate before completion and the new one after', () => {
    expect(run([improved(9)], 9).produced).toBe(90);
    expect(run([improved(9)], 10).produced).toBe(102); // 90 + 12.5, not 125
    expect(run([improved(0)], 4).produced).toBe(50);
    expect(run([improved(9)], 10).profile).toMatchObject({ ratePerHour: 12.5, capacity: 150 });
  });

  it('adds bonuses together, and ignores research about other things', () => {
    const deep = { researchId: 'deep_mining', completedAt: 2 * HOUR_MS };
    const unrelated = { researchId: 'cavalry_training', completedAt: HOUR_MS };
    const result = run([deep, unrelated, improved(1)], 3);
    expect(result.profile.ratePerHour).toBe(15);
    expect(result.produced).toBe(37); // 10 + 12.5 + 15
  });

  it('starts filling the extra storage when research raises the capacity', () => {
    // Full at 120 from hour 12; the extra 30 units take 2.4 hours from hour 20.
    expect(run([improved(20)], 20).produced).toBe(120);
    expect(run([improved(20)], 21).produced).toBe(132);
    expect(run([improved(20)], 40).produced).toBe(150);
  });

  it('gives the same total however often it is collected', () => {
    for (let split = 0; split <= 10; split += 0.37) {
      const first = run([improved(6.3)], split);
      const rest = run([improved(6.3)], 10, 0, first.lastProductionAt);
      expect(
        Math.abs(first.produced + rest.produced - run([improved(6.3)], 10).produced),
      ).toBeLessThanOrEqual(1);
    }
  });
});

describe('the moment storage is full', () => {
  it('is exactly when accrual reaches the capacity', () => {
    for (const [ratePerHour, stored] of [
      [10, 0],
      [12.5, 37],
      [7.777, 119],
    ] as const) {
      const input = { ratePerHour, capacity: 120, stored, lastProductionAt: 12_345 };
      const full = storageFullAt(input)!;
      const heldAt = (now: number) => stored + accrueProduction({ ...input, now }).produced;
      expect(heldAt(full)).toBe(120);
      expect(heldAt(full - 1)).toBe(119);
    }
  });

  it('is at once for full storage, and never without production', () => {
    expect(storageFullAt({ ...base, stored: 120, lastProductionAt: 500 })).toBe(500);
    expect(storageFullAt({ ...base, ratePerHour: 0 })).toBeNull();
  });
});
