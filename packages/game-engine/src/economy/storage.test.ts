import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { countOf, fitInto, serviceRadius, warehousesAround } from './storage';

const registry = loadDefaultDefinitions();
const at = (id: string, tileX: number, tileY: number, buildingType = 'warehouse') => ({
  id,
  buildingType,
  tileX,
  tileY,
});

describe('what fits into a warehouse', () => {
  const goods = { wood: 30, iron: 50, gold: 20 };

  it('is everything while there is room, and then the first by id', () => {
    expect(countOf(goods)).toBe(100);
    expect(fitInto(goods, 100)).toEqual(goods);
    expect(fitInto(goods, 45)).toEqual({ gold: 20, iron: 25 });
    expect(fitInto(goods, 0)).toEqual({});
  });

  it('takes the same goods whatever order they are listed in', () => {
    const turned = Object.fromEntries(Object.entries(goods).reverse());
    expect(fitInto(turned, 45)).toEqual(fitInto(goods, 45));
  });
});

describe('the warehouses around a building', () => {
  it('are those within five tiles as the crow flies, the nearest first', () => {
    const stores = [at('far', 15, 10), at('near', 11, 10), at('corner', 14, 14), at('out', 16, 10)];
    const found = warehousesAround(registry, 'collects', stores, { tileX: 10, tileY: 10 });
    expect(found.map((w) => w.id)).toEqual(['near', 'far']);
  });

  it('include storage huts, which reach three tiles', () => {
    const stores = [at('far', 13, 10, 'storage_hut'), at('out', 14, 10, 'storage_hut')];
    const found = warehousesAround(registry, 'collects', stores, { tileX: 10, tileY: 10 });
    expect(found.map((w) => w.id)).toEqual(['far']);
  });

  it('do not include those that only store', () => {
    const stores = [at('bulk', 10, 11, 'fulfillment_centre')];
    for (const service of ['collects', 'supplies'] as const) {
      expect(warehousesAround(registry, service, stores, { tileX: 10, tileY: 10 })).toEqual([]);
    }
  });

  it('can do one thing and not the other', () => {
    const warehouse = registry.buildings.get('warehouse')!;
    const collector = {
      ...warehouse,
      id: 'collector',
      storage: { capacity: 10, collects: true, supplies: false, radius: 2 },
    };
    const own = { ...registry, buildings: new Map([['collector', collector]]) };
    expect(serviceRadius(own, 'collector', 'collects')).toBe(2);
    expect(serviceRadius(own, 'collector', 'supplies')).toBeNull();
  });

  it('do not include buildings that store nothing', () => {
    const stores = [at('a', 10, 11, 'factory')];
    expect(warehousesAround(registry, 'collects', stores, { tileX: 10, tileY: 10 })).toEqual([]);
  });
});
