import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { countOf, fitInto, warehousesAround } from './storage';

const registry = loadDefaultDefinitions();
const at = (id: string, tileX: number, tileY: number, buildingType = 'warehouse') => ({
  id,
  buildingType,
  tileX,
  tileY,
});

describe('what fits into a warehouse', () => {
  it('is everything while there is room, and then the first of the list', () => {
    const goods = { wood: 30, iron: 50, gold: 20 };
    expect(countOf(goods)).toBe(100);
    expect(fitInto(goods, 100)).toEqual(goods);
    expect(fitInto(goods, 45)).toEqual({ wood: 30, iron: 15 });
    expect(fitInto(goods, 0)).toEqual({});
  });
});

describe('the warehouses around a building', () => {
  it('are those within three tiles as the crow flies, the nearest first', () => {
    const stores = [at('far', 13, 10), at('near', 11, 10), at('corner', 13, 13), at('out', 14, 10)];
    const found = warehousesAround(registry, stores, { tileX: 10, tileY: 10 });
    expect(found.map((w) => w.id)).toEqual(['near', 'far']);
  });

  it('do not include buildings that store nothing', () => {
    const stores = [at('a', 10, 11, 'factory')];
    expect(warehousesAround(registry, stores, { tileX: 10, tileY: 10 })).toEqual([]);
  });
});
