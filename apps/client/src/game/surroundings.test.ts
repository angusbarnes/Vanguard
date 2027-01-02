import type { AreaUpdate, PublicBuilding, SettlementBlock } from '@vanguard/shared';
import { expect, it } from 'vitest';
import { applyUpdate, NOTHING_AROUND } from './surroundings';

const update = (change: Partial<AreaUpdate>): AreaUpdate => ({
  fresh: false,
  buildings: [],
  armies: [],
  convoys: [],
  gone: [],
  battles: [],
  own: { buildings: [], armies: false, convoys: false },
  settlements: null,
  territory: null,
  ...change,
});
const building = (id: string, name = id) => ({ id, name }) as unknown as PublicBuilding;
const block = (x: number, parts: number) =>
  ({ x, y: 0, parts: new Array(parts).fill({}) }) as unknown as SettlementBlock;

it('puts, replaces and removes what it is told', () => {
  let around = applyUpdate(NOTHING_AROUND, update({ buildings: [building('a'), building('b')] }));
  around = applyUpdate(around, update({ buildings: [building('b', 'new')], gone: ['a', 'x'] }));
  expect([...around.buildings.values()]).toEqual([building('b', 'new')]);
  // What did not change is the same object, so nothing is drawn again.
  expect(applyUpdate(around, update({ gone: ['x'] })).buildings).toBe(around.buildings);
});

it('starts over with a fresh picture, but keeps settlements until there are new ones', () => {
  const before = applyUpdate(
    NOTHING_AROUND,
    update({
      buildings: [building('a')],
      settlements: { all: true, blocks: [block(0, 1), block(4, 1)] },
    }),
  );
  const fresh = applyUpdate(before, update({ fresh: true, buildings: [building('b')] }));
  expect([...fresh.buildings.keys()]).toEqual(['b']);
  expect(fresh.settlements).toBe(before.settlements);
  const emptied = applyUpdate(
    fresh,
    update({ settlements: { all: false, blocks: [block(0, 0)] } }),
  );
  expect([...emptied.settlements.values()]).toEqual([block(4, 1)]);
});
