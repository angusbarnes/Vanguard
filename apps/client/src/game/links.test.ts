import type { OwnedBuilding } from '@vanguard/shared';
import { describe, expect, it } from 'vitest';
import { definitions } from './definitions';
import { linkableStores, productOf, supplyLines, waitsForPlayer } from './links';

const all = [...definitions.buildings.values()];
const warehouse = all.find((d) => d.storage?.collects && d.storage.supplies)!;
const recipe = [...definitions.recipes.values()].find((r) =>
  Object.keys(r.outputs).some((id) => !definitions.units.has(id)),
)!;

const building = (id: string, buildingType: string, x: number, more: Partial<OwnedBuilding> = {}) =>
  ({
    id,
    buildingType,
    name: null,
    x,
    y: 0,
    status: 'active',
    damagedAt: null,
    autoCollect: false,
    autoSupply: false,
    deliverToId: null,
    drawFromId: null,
    job: null,
    continuousRecipeId: null,
    production: null,
    ...more,
  }) as unknown as OwnedBuilding;
const maker = (more: Partial<OwnedBuilding> = {}) => building('maker', recipe.madeAt[0]!, 0, more);

describe('supply lines', () => {
  it('go to and from the chosen stores, and nowhere else', () => {
    const own = [
      maker({ deliverToId: 'a', drawFromId: 'b' }),
      building('a', warehouse.id, 1),
      building('b', warehouse.id, 2, { autoCollect: true, autoSupply: true }),
    ];
    expect(supplyLines(own, [])).toEqual([
      { kind: 'deliver', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, automatic: false },
      { kind: 'draw', from: { x: 2, y: 0 }, to: { x: 0, y: 0 }, automatic: false },
    ]);
  });

  it('come from the warehouses around a building that has none', () => {
    const near = building('near', warehouse.id, 1, { autoCollect: true, autoSupply: true });
    const far = building('far', warehouse.id, 500, { autoCollect: true, autoSupply: true });
    expect(supplyLines([maker(), far, near], [])).toEqual([
      { kind: 'deliver', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, automatic: true },
      { kind: 'draw', from: { x: 1, y: 0 }, to: { x: 0, y: 0 }, automatic: true },
    ]);
    const damaged = { ...near, damagedAt: '2027-01-01T00:00:00Z' };
    expect(supplyLines([maker(), damaged], [])).toEqual([]);
  });

  it('follow schedules, as long as both stores are there', () => {
    const own = [building('a', warehouse.id, 1), building('b', warehouse.id, 9)];
    const lines = supplyLines(own, [
      { fromBuildingId: 'a', toBuildingId: 'b' },
      { fromBuildingId: 'a', toBuildingId: 'gone' },
    ]);
    expect(lines).toEqual([
      { kind: 'schedule', from: { x: 1, y: 0 }, to: { x: 9, y: 0 }, automatic: false },
    ]);
  });
});

it('tells whether goods wait for the player', () => {
  const store = (more: Partial<OwnedBuilding>) => building('store', warehouse.id, 1, more);
  const waits = (b: OwnedBuilding, more: Partial<OwnedBuilding> = {}) =>
    waitsForPlayer([b, store(more)], b);
  expect(waits(maker())).toBe(true);
  expect(waits(maker(), { autoCollect: true })).toBe(false);
  expect(waits(maker({ deliverToId: 'store' }))).toBe(false);
  expect(waits(maker(), { autoCollect: true, damagedAt: '2027-01-01T00:00:00Z' })).toBe(true);
  expect(waits(store({}))).toBe(false);
});

it('offers the stores in range, the nearest first', () => {
  const range = definitions.config.storeLinkRange;
  const own = [
    building('edge', warehouse.id, range),
    building('near', warehouse.id, 1),
    building('beyond', warehouse.id, range + 1),
  ];
  expect(linkableStores(own, maker(), 'deliver').map((s) => s.id)).toEqual(['near', 'edge']);
  // A store has no store of its own.
  expect(linkableStores(own, own[1]!, 'deliver')).toEqual([]);
});

it('shows what a building makes only if that could be something else', () => {
  const output = Object.keys(recipe.outputs)[0];
  expect(productOf(maker())).toBeNull();
  expect(productOf(maker({ continuousRecipeId: recipe.id }))).toBe(output);
  const producing = (several: boolean) => {
    const type = all.find(
      (d) => d.production && Object.keys(d.production.baseRatePerHour).length > 1 === several,
    )!;
    const assetId = Object.keys(type.production!.baseRatePerHour)[0]!;
    const production = { assetId } as OwnedBuilding['production'];
    return [productOf(building('p', type.id, 0, { production })), assetId];
  };
  const [chosen, crop] = producing(true);
  expect(chosen).toBe(crop);
  expect(producing(false)[0]).toBeNull();
});
