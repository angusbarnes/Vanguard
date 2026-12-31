import { describe, expect, it } from 'vitest';
import { splitContents } from '../assets/definitions';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { jobTotals, recipesFor, yieldsGoods } from './recipes';

const registry = loadDefaultDefinitions();

describe('recipes', () => {
  it('belong to building types', () => {
    const ids = (type: string) => recipesFor(registry, type).map((r) => r.id);
    expect(ids('factory')).toEqual([
      'fuel',
      'ammunition',
      'shells',
      'firearms',
      'engines',
      'armoured_car',
      'tank',
      'field_artillery',
      'siege_howitzer',
    ]);
    expect(ids('barracks')).toEqual([
      'infantry',
      'cavalry',
      'machine_gunners',
      'anti_tank',
      'engineers',
    ]);
    expect(ids('outpost')).toEqual([]);
  });

  it('decide which buildings hold goods to collect', () => {
    const yielding = [...registry.buildings.values()].filter((b) => yieldsGoods(registry, b));
    expect(yielding.map((b) => b.id).sort()).toEqual([
      'apiary',
      'chicken_farm',
      'cow_farm',
      'customs_house',
      'factory',
      'farm',
      'fishery',
      'lumbermill',
      'mine',
      'refinery',
      'rig',
      'scrapyard',
    ]);
  });

  it('scale with quantity', () => {
    expect(jobTotals(registry.recipes.get('tank')!, 3)).toEqual({
      inputs: { iron: 150, copper: 30, gold: 60, fuel: 30, engines: 6 },
      outputs: { tank: 3 },
      durationMs: 12 * HOUR_MS,
    });
  });
});

it('separates goods from units', () => {
  expect(splitContents(registry, { fuel: 5, tank: 2, iron: 1 })).toEqual({
    goods: { fuel: 5, iron: 1 },
    units: { tank: 2 },
  });
});
