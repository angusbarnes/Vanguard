import { describe, expect, it } from 'vitest';
import type { PositionedDeposit } from '@vanguard/shared';
import { buildingDefinition, definitions } from './definitions';
import type { WorldMapData } from './map/WorldMapData';
import { allowedTiles, BUILD_CATEGORIES, categoryOf, placementChecker } from './placement';

const mine = buildingDefinition('mine')!;
const [low, high] = [...definitions.abundanceGrades.values()].sort(
  (a, b) => a.productionMultiplier - b.productionMultiplier,
);
const iron: PositionedDeposit[] = [
  { x: 1, y: 0, resourceId: 'iron', abundanceGradeId: low!.id },
  { x: 1, y: 0, resourceId: 'copper', abundanceGradeId: high!.id },
];
const world = {
  width: 3,
  height: 1,
  terrainAt: () => 'hills',
  depositsNear: (x: number, y: number) => iron.filter((d) => d.x === x && d.y === y),
} as unknown as WorldMapData;
const situation = { world, worldBuildings: [], ownBuildings: [], playerId: 'alice' };

describe('placement', () => {
  it('marks the tiles where a mine has something to work', () => {
    expect([...allowedTiles(mine, situation)]).toEqual([0, 1, 0]);
  });

  it('offers the deposit that yields most first', () => {
    const { deposits } = placementChecker(mine, situation)({ x: 1, y: 0 });
    expect(deposits.map((d) => d.resourceId)).toEqual(['copper', 'iron']);
  });

  it('has something to build in every category', () => {
    const used = new Set([...definitions.buildings.values()].map(categoryOf));
    expect(BUILD_CATEGORIES.map((c) => c.id).filter((id) => !used.has(id))).toEqual([]);
  });
});
