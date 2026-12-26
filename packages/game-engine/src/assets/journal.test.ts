import { describe, expect, it } from 'vitest';
import {
  instanceMoves,
  instanceTransferEntries,
  netBalanceChanges,
  transferEntries,
  validateJournal,
} from './journal';

describe('journal', () => {
  it('accepts balanced fungible and unique movements', () => {
    expect(() =>
      validateJournal([
        ...transferEntries('a', 'b', { iron: 5, wood: 2 }),
        ...instanceTransferEntries('system', 'a', 'mine', 'i1'),
      ]),
    ).not.toThrow();
  });

  it('rejects anything that would create or destroy value', () => {
    expect(() => validateJournal([])).toThrow(/at least one/);
    expect(() => validateJournal([{ accountId: 'a', assetId: 'iron', delta: 5 }])).toThrow(
      /sum to 5/,
    );
    // Balanced overall, but not per asset.
    expect(() =>
      validateJournal([
        { accountId: 'a', assetId: 'iron', delta: -5 },
        { accountId: 'b', assetId: 'gold', delta: 5 },
      ]),
    ).toThrow(/not zero/);
    expect(() =>
      validateJournal([{ accountId: 'a', assetId: 'mine', instanceId: 'i1', delta: 1 }]),
    ).toThrow(/exactly one account/);
  });

  it('rejects fractional, zero and non-finite quantities', () => {
    for (const delta of [0.5, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        validateJournal([
          { accountId: 'a', assetId: 'iron', delta },
          { accountId: 'b', assetId: 'iron', delta: -delta },
        ]),
      ).toThrow(/Invalid quantity/);
    }
  });

  it('nets movements per account in a stable order', () => {
    const entries = [
      ...transferEntries('system', 'building', { iron: 10 }),
      ...transferEntries('building', 'alice', { iron: 10, copper: 1 }),
    ];
    expect(netBalanceChanges(entries)).toEqual([
      { accountId: 'alice', assetId: 'copper', delta: 1 },
      { accountId: 'alice', assetId: 'iron', delta: 10 },
      { accountId: 'building', assetId: 'copper', delta: -1 },
      { accountId: 'system', assetId: 'iron', delta: -10 },
    ]);
  });

  it('extracts instance moves', () => {
    expect(instanceMoves(instanceTransferEntries('a', 'b', 'mine', 'i1'))).toEqual([
      { instanceId: 'i1', from: 'a', to: 'b' },
    ]);
  });
});
