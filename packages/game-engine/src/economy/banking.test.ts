import { describe, expect, it } from 'vitest';
import {
  collectMoney,
  fullestVaults,
  raidedMoney,
  spreadMoney,
  tariffOn,
  type Vault,
} from './banking';

const vault = (accountId: string, balance: number, limit = 100, frozen = false): Vault => ({
  accountId,
  balance,
  limit,
  frozen,
});

describe('money in accounts', () => {
  it('spills over into the next account, past what is full or frozen', () => {
    const vaults = [vault('a', 90), vault('b', 0, 100, true), vault('c', 100), vault('d', 50)];
    expect(spreadMoney(40, vaults)).toEqual({
      placed: new Map([
        ['a', 10],
        ['d', 30],
      ]),
      left: 0,
    });
    expect(spreadMoney(100, vaults).left).toBe(40);
  });

  it('puts nothing into an account that is above its limit', () => {
    expect(spreadMoney(5, [vault('a', 120)])).toEqual({ placed: new Map(), left: 5 });
  });

  it('takes the tariff from the fullest account first, frozen or not', () => {
    const vaults = [vault('a', 30), vault('b', 50, 100, true), vault('c', 40)];
    expect(tariffOn(vaults, 50)).toBe(60);
    expect([...collectMoney(60, vaults)]).toEqual([
      ['b', 50],
      ['c', 10],
    ]);
    expect(tariffOn([vault('a', 9)], 10)).toBe(0);
  });

  it('pays from the fullest account that is not frozen, and then from the next', () => {
    const vaults = [vault('a', 30), vault('b', 90, 100, true), vault('c', 40), vault('d', 30)];
    const payers = fullestVaults(vaults);
    expect(payers.map((v) => v.accountId)).toEqual(['c', 'a', 'd']);
    expect([...collectMoney(25, payers)]).toEqual([['c', 25]]);
    expect([...collectMoney(75, payers)]).toEqual([
      ['c', 40],
      ['a', 30],
      ['d', 5],
    ]);
  });

  it('yields the same part of a bank in one hit or in many', () => {
    const once = raidedMoney(1_000_000, { before: 150, after: 0, full: 150 }, 50);
    expect(once).toBe(500_000);
    let balance = 1_000_000;
    for (let health = 150; health > 0; health -= 10) {
      balance -= raidedMoney(balance, { before: health, after: health - 10, full: 150 }, 50);
    }
    expect(Math.abs(balance - 500_000)).toBeLessThan(20);
    // Half of it was shelled away first, so less is left to take.
    expect(raidedMoney(1000, { before: 75, after: 0, full: 150 }, 50)).toBe(333);
    expect(raidedMoney(1000, { before: 150, after: 0, full: 150 }, 100)).toBe(1000);
  });
});
