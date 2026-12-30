import { describe, expect, it } from 'vitest';
import {
  ABUNDANCE_GRADE_DEFINITIONS,
  BUILDING_DEFINITIONS,
  GAME_CONFIG,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  type BuildingDefinition,
} from '@vanguard/shared';
import { createDefinitionRegistry, DefinitionValidationError } from './registry';
import { loadDefaultDefinitions } from './defaults';

const base = {
  terrain: TERRAIN_DEFINITIONS,
  resources: RESOURCE_DEFINITIONS,
  abundanceGrades: ABUNDANCE_GRADE_DEFINITIONS,
  buildings: BUILDING_DEFINITIONS,
  config: GAME_CONFIG,
};

describe('definition registry', () => {
  it('loads the shipped definitions', () => {
    const registry = loadDefaultDefinitions();
    expect(registry.terrain.size).toBe(6);
    expect(registry.resources.size).toBe(5);
    expect(registry.terrain.get('water')?.constructionPolicy).toBe('restricted');
    expect(registry.terrain.get('mountains')?.constructionPolicy).toBe('restricted');
    expect(registry.terrain.get('forest')?.naturalResources).toContain('wood');
  });

  it('rejects duplicate ids', () => {
    expect(() =>
      createDefinitionRegistry({
        ...base,
        resources: [...RESOURCE_DEFINITIONS, RESOURCE_DEFINITIONS[0]],
      }),
    ).toThrow(/duplicate resource id "iron"/);
  });

  it('rejects terrain that references an unknown resource', () => {
    const badTerrain = {
      id: 'swamp',
      name: 'Swamp',
      description: '',
      constructionPolicy: 'general' as const,
      naturalResources: ['peat'],
    };
    expect(() =>
      createDefinitionRegistry({ ...base, terrain: [...TERRAIN_DEFINITIONS, badTerrain] }),
    ).toThrow(DefinitionValidationError);
  });

  it('rejects ids that are not snake_case', () => {
    const badResource = {
      id: 'Iron Ore',
      name: 'Iron ore',
      description: '',
      category: 'mineral' as const,
    };
    expect(() =>
      createDefinitionRegistry({ ...base, resources: [...RESOURCE_DEFINITIONS, badResource] }),
    ).toThrow(`resource #${RESOURCE_DEFINITIONS.length} is invalid`);
  });

  it('rejects inconsistent building definitions', () => {
    const mine: BuildingDefinition = BUILDING_DEFINITIONS[1];
    const withMine = (change: Partial<BuildingDefinition>) => () =>
      createDefinitionRegistry({ ...base, buildings: [{ ...mine, ...change }] });

    expect(withMine({})).not.toThrow();
    expect(withMine({ id: 'iron' })).toThrow(/same id as a resource/);
    // No shipped terrain forbids all building, so add one that does.
    const lava = {
      id: 'lava',
      name: 'Lava',
      description: '',
      constructionPolicy: 'none' as const,
      naturalResources: [],
    };
    expect(() =>
      createDefinitionRegistry({
        ...base,
        terrain: [...TERRAIN_DEFINITIONS, lava],
        buildings: [{ ...mine, placement: { ...mine.placement, terrain: ['lava'] } }],
      }),
    ).toThrow(/nothing can be built/);
    expect(withMine({ construction: { ...mine.construction, cost: { unobtainium: 1 } } })).toThrow(
      /unknown resource "unobtainium"/,
    );
    expect(withMine({ production: { baseRatePerHour: { iron: 10 }, storageHours: 12 } })).toThrow(
      /exactly the resources it extracts/,
    );
  });

  it('rejects duplicate abundance ranks', () => {
    const grades = [
      ...ABUNDANCE_GRADE_DEFINITIONS,
      { id: 'legendary', name: 'Legendary', rank: 0, productionMultiplier: 3 },
    ];
    expect(() => createDefinitionRegistry({ ...base, abundanceGrades: grades })).toThrow(
      /rank 0 is used more than once/,
    );
  });
});
