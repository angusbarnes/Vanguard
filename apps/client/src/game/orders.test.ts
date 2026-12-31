import { describe, expect, it } from 'vitest';
import type { Army, Battle, Convoy, PublicBuilding } from '@vanguard/shared';
import { orderFor, previewOrder, type OrderWorld } from './orders';

// Only what the rules for orders look at.
const army = (change: Partial<Army> = {}) =>
  ({
    id: 'mine',
    ownerId: 'alice',
    ownerName: 'Alice',
    name: 'First',
    battleId: null,
    size: 10,
    start: { x: 0.5, y: 0.5 },
    destination: { x: 0.5, y: 0.5 },
    departureAt: '2027-01-01T00:00:00.000Z',
    arrivalAt: '2027-01-01T00:00:00.000Z',
    ...change,
  }) as Army;
const building = (change: Partial<PublicBuilding> = {}) =>
  ({
    id: 'b',
    ownerId: 'bob',
    ownerName: 'Bob',
    buildingType: 'mine',
    name: null,
    status: 'active',
    x: 3,
    y: 4,
    health: 100,
    ...change,
  }) as PublicBuilding;
const battle = (armies: { armyId: string; ownerId: string; side: 1 | 2 }[]) =>
  ({ id: 'fight', name: 'Fight', completedAt: null, armies }) as unknown as Battle;

const world = (change: Partial<OrderWorld> = {}): OrderWorld => ({
  worldBuildings: [],
  armies: [],
  convoys: [],
  battles: [],
  ...change,
});
const at = { x: 3.5, y: 4.5 };

describe('orderFor', () => {
  it('walks to an empty tile', () => {
    expect(orderFor(army(), at, world())).toEqual({ type: 'move' });
  });

  it("attacks a rival's building and enters an own garrison", () => {
    const attack = orderFor(army(), at, world({ worldBuildings: [building()] }));
    expect(attack.type).toBe('attack');
    const barracks = building({ ownerId: 'alice', buildingType: 'barracks' });
    expect(orderFor(army(), at, world({ worldBuildings: [barracks] })).type).toBe('station');
  });

  it('walks to an own building that houses no units, or not yet', () => {
    for (const own of [
      building({ ownerId: 'alice' }),
      building({ ownerId: 'alice', buildingType: 'barracks', status: 'under_construction' }),
    ]) {
      expect(orderFor(army(), at, world({ worldBuildings: [own] })).type).toBe('move');
    }
  });

  it('prefers an army on a building to the building', () => {
    const rival = army({ id: 'theirs', ownerId: 'bob' });
    const situation = world({ worldBuildings: [building()], armies: [rival] });
    expect(orderFor(army(), { ...at, armyId: 'theirs' }, situation).type).toBe('pursue');
  });

  it('raids a convoy', () => {
    const convoy = { id: 'c', ownerId: 'bob' } as Convoy;
    const order = orderFor(army(), { ...at, convoyId: 'c' }, world({ convoys: [convoy] }));
    expect(order).toEqual({ type: 'raid', convoy });
  });

  it('only asks for a side in a battle of others', () => {
    const own = battle([{ armyId: 'x', ownerId: 'alice', side: 2 }]);
    const others = battle([{ armyId: 'x', ownerId: 'carol', side: 2 }]);
    const target = { ...at, battleId: 'fight' };
    expect(orderFor(army(), target, world({ battles: [own] }))).toMatchObject({ side: 2 });
    expect(orderFor(army(), target, world({ battles: [others] }))).toMatchObject({ side: null });
  });

  it('can only retreat out of a battle', () => {
    const fighting = army({ battleId: 'fight' });
    expect(orderFor(fighting, at, world({ worldBuildings: [building()] })).type).toBe('move');
  });
});

describe('previewOrder', () => {
  it('tells how far it is, up to where the siege starts, and what will happen', () => {
    const now = Date.parse('2027-01-01T01:00:00.000Z');
    const order = { type: 'attack', building: building() } as const;
    const preview = previewOrder(army(), { infantry: 10 }, at, order, now, null);
    expect(preview.title).toBe("Attack Bob's Mine (3, 4)");
    expect(preview.detail).toMatch(/^4\.0 tiles, /);
    expect(preview.hostile).toBe(true);
  });
});
