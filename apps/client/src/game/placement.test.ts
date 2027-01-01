import { describe, expect, it } from 'vitest';
import type { PositionedDeposit } from '@vanguard/shared';
import { buildingDefinition, definitions } from './definitions';
import type { Chunk, WorldMapData } from './map/WorldMapData';
import { BUILD_CATEGORIES, categoryOf, placementChecker, PlacementSurvey } from './placement';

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
  isKnown: () => true,
  terrainAt: () => 'hills',
  depositsNear: (x: number, y: number) => iron.filter((d) => d.x === x && d.y === y),
} as unknown as WorldMapData;
const situation = {
  world,
  worldBuildings: [],
  claims: { capitals: [], standing: {} },
  ownBuildings: [],
  playerId: 'alice',
};

describe('placement', () => {
  const chunk = { bounds: { x: 0, y: 0, width: 3, height: 1 } } as Chunk;

  it('marks the tiles where a mine has something to work', () => {
    expect(new PlacementSurvey(mine, situation).chunk(chunk)).toEqual(Uint8Array.of(0, 1, 0));
  });

  it('marks nothing until the surroundings are known', () => {
    const unknown = { ...world, isKnown: () => false } as unknown as WorldMapData;
    const survey = new PlacementSurvey(mine, { ...situation, world: unknown });
    expect(survey.chunk(chunk)).toBeNull();
    expect(survey.allows({ x: 1, y: 0 })).toBe(false);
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
