import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { canLink, canSchedule, deliveryStores, linkRefusal, scheduledLoad } from './logistics';
import { recycle } from './recycling';
import { distribute, fitting, lacksRoomFor, roomFor, type Room } from './storage';

/** Limits, links, schedules and waste (spec 8.9, 8.14 to 8.16). */

const registry = loadDefaultDefinitions();
const { storeLinkRange, convoy } = registry.config;

describe('the goods of a building', () => {
  const store = (id: string, tileX: number, autoCollect = true, buildingType = 'warehouse') => ({
    id,
    buildingType,
    tileX,
    tileY: 0,
    autoCollect,
  });
  const from = (deliverToId: string | null, stores: ReturnType<typeof store>[]) =>
    deliveryStores(registry, { tileX: 0, tileY: 0, deliverToId }, stores).map((s) => s.id);

  it('go to the chosen store alone, whether it collects or not', () => {
    const stores = [store('near', 1), store('chosen', 9, false)];
    expect(from('chosen', stores)).toEqual(['chosen']);
    // Damaged, so it is not among those at work.
    expect(from('chosen', [store('near', 1)])).toEqual([]);
  });

  it('go to the stores around it that collect, and nowhere without one', () => {
    expect(from(null, [store('far', 3), store('off', 1, false), store('near', 2)])).toEqual([
      'near',
      'far',
    ]);
    expect(from(null, [store('beyond', 100), store('capital', 1, true, 'capital')])).toEqual([]);
  });
});

describe('a limit on an item', () => {
  const room: Room = { of: 'everything', free: 100, limits: { iron: 50 }, taken: { iron: 30 } };

  it('leaves room for the rest of it, and for everything else', () => {
    expect(roomFor(room, 'iron')).toBe(20);
    expect(roomFor(room, 'wood')).toBe(100);
    expect(fitting({ iron: 60, wood: 90 }, room)).toEqual({ iron: 20, wood: 80 });
    expect(lacksRoomFor({ iron: 21 }, room)).toBe('iron');
  });

  it('takes nothing more when there is too much already', () => {
    expect(roomFor({ ...room, taken: { iron: 80 } }, 'iron')).toBe(0);
  });

  it('counts for everybody who delivers, and the rest goes elsewhere', () => {
    // They are filled, so new ones each time.
    const stores = () => [
      { accountId: 'a', room },
      { accountId: 'b', room: { of: 'everything' as const, free: 5 } },
    ];
    expect(distribute({ iron: 30 }, stores())).toMatchObject({
      parts: [
        { to: 'a', goods: { iron: 20 } },
        { to: 'b', goods: { iron: 5 } },
      ],
      left: { iron: 5 },
    });
    expect(distribute({ iron: 30 }, stores().slice(0, 1)).left).toEqual({ iron: 10 });
  });
});

describe('a link to a store', () => {
  const at = (buildingType: string, tileX: number) => ({
    id: buildingType,
    buildingType,
    tileX,
    tileY: 0,
  });
  const refusal = (type: string, x: number, link: 'deliver' | 'draw') =>
    linkRefusal(registry, { tileX: 0, tileY: 0 }, at(type, x), link);

  it('is for what makes or uses something', () => {
    expect(canLink(registry, 'mine', 'deliver')).toBe(true);
    expect(canLink(registry, 'mine', 'draw')).toBe(false);
    expect(canLink(registry, 'factory', 'draw')).toBe(true);
    expect(canLink(registry, 'house', 'draw')).toBe(true);
    expect(canLink(registry, 'warehouse', 'deliver')).toBe(false);
  });

  it('reaches a certain distance, and not every store', () => {
    expect(refusal('warehouse', storeLinkRange, 'deliver')).toBeNull();
    expect(refusal('warehouse', storeLinkRange + 1, 'deliver')).toBe('STORE_TOO_FAR');
    expect(refusal('mine', 1, 'deliver')).toBe('NOT_A_WAREHOUSE');
    expect(refusal('keep', 1, 'deliver')).toBe('LOOT_ONLY');
    expect(refusal('keep', 1, 'draw')).toBeNull();
    expect(refusal('recovery_centre', 1, 'deliver')).toBeNull();
    expect(refusal('recovery_centre', 1, 'draw')).toBe('TO_BE_DESTROYED');
  });
});

describe('a scheduled convoy', () => {
  const room: Room = { of: 'everything', free: 1000 };
  const goods = { iron: { amount: 100, keep: 50 }, wood: { amount: 10, keep: 0 } };

  it('goes between large stores only', () => {
    for (const { id, storage } of registry.buildings.values()) {
      const isLarge = (storage?.capacity ?? 0) >= convoy.scheduleMinCapacity;
      expect(canSchedule(registry, id, 'from')).toBe(isLarge);
      expect(canSchedule(registry, id, 'to')).toBe(isLarge && !storage?.lootOnly);
    }
  });

  it('takes what there is above the minimum, up to its amount, as far as there is room', () => {
    expect(scheduledLoad(goods, { iron: 500, wood: 4 }, room)).toEqual({
      load: { iron: 100, wood: 4 },
    });
    expect(scheduledLoad(goods, { iron: 70 }, room)).toEqual({ load: { iron: 20 } });
    expect(scheduledLoad(goods, { iron: 500 }, { ...room, free: 30 })).toEqual({
      load: { iron: 30 },
    });
  });

  it('stays at home with nothing to send, or nowhere to put it', () => {
    expect(scheduledLoad(goods, { iron: 50 }, room)).toEqual({ reason: 'nothing' });
    expect(scheduledLoad(goods, { iron: 51 }, { ...room, free: 0 })).toEqual({ reason: 'no_room' });
  });
});

describe('recycling', () => {
  const rules = { perHour: 1000, coinChancePercent: 10 };
  const hour = (at: number) => recycle(rules, { iron: 5000 }, { buildingId: 'tip', at });

  it('destroys so much an hour, and finds coins by a chance for each thing', () => {
    const found = Array.from({ length: 50 }, (_, i) => hour(i * HOUR_MS));
    expect(found.every((f) => f.destroyed['iron'] === 1000)).toBe(true);
    const average = found.reduce((sum, f) => sum + f.coins, 0) / found.length;
    expect(average).toBeGreaterThan(90);
    expect(average).toBeLessThan(110);
    expect(new Set(found.map((f) => f.coins)).size).toBeGreaterThan(5);
  });

  it('gives the same when the same hour happens again', () => {
    expect(hour(HOUR_MS)).toEqual(hour(HOUR_MS));
  });

  it('knows always and never', () => {
    const at = { buildingId: 'tip', at: 0 };
    expect(recycle({ ...rules, coinChancePercent: 100 }, { iron: 7 }, at).coins).toBe(7);
    expect(recycle({ ...rules, coinChancePercent: 0 }, { iron: 7 }, at).coins).toBe(0);
  });
});
