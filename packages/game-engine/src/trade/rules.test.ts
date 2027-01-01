import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { checkTradeTerms, transferRefusal, type TradeSide } from './rules';

const registry = loadDefaultDefinitions();
const side = (more: Partial<TradeSide> = {}): TradeSide => ({
  goods: {},
  units: {},
  buildings: [],
  trophies: [],
  ...more,
});
const check =
  (offered: Partial<TradeSide>, requested: Partial<TradeSide> = {}) =>
  () =>
    checkTradeTerms(registry, side(offered), side(requested));

describe('the terms of an offer', () => {
  it('may mix goods, units, buildings and trophies', () => {
    expect(
      check(
        { goods: { iron: 5, ammunition: 2 }, units: { tank: 1 }, trophies: ['t'] },
        { goods: { gold: 10 }, units: { infantry: 5 }, buildings: ['b'] },
      ),
    ).not.toThrow();
  });

  it('may be a gift, but never a plain request', () => {
    expect(check({ goods: { iron: 1 } })).not.toThrow();
    expect(check({}, { goods: { iron: 1 } })).toThrow('Offer something');
  });

  it('cannot ask for a trophy, or name what does not exist or twice', () => {
    expect(check({ goods: { iron: 1 } }, { trophies: ['t'] })).toThrow('not asked for');
    expect(check({ goods: { unicorns: 1 } })).toThrow('not a resource');
    expect(check({ goods: { tank: 1 } })).toThrow('not a resource');
    expect(check({ units: { iron: 1 } })).toThrow('not a unit');
    expect(check({ buildings: ['a', 'a'] })).toThrow('twice');
  });
});

it('keeps a building where it is while it is busy', () => {
  const free = {
    finished: true,
    repairing: false,
    underAttack: false,
    unitsInEscrow: false,
    holdsMoney: false,
  };
  expect(transferRefusal(free)).toBeNull();
  expect(transferRefusal({ ...free, finished: false })?.code).toBe('BUILDING_NOT_READY');
  expect(transferRefusal({ ...free, repairing: true })?.code).toBe('BUILDING_UNDER_REPAIR');
  expect(transferRefusal({ ...free, underAttack: true })?.code).toBe('BUILDING_UNDER_ATTACK');
  expect(transferRefusal({ ...free, unitsInEscrow: true })?.code).toBe('UNITS_IN_ESCROW');
  expect(transferRefusal({ ...free, holdsMoney: true })?.code).toBe('BANK_NOT_EMPTY');
});
