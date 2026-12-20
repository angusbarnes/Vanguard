import { describe, expect, it } from 'vitest';
import {
  ABUNDANCE_GRADE_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TERRAIN_DEFINITIONS,
} from '@vanguard/shared';
import { createDefinitionRegistry, DefinitionValidationError } from './registry';
import { loadDefaultDefinitions } from './defaults';

const base = {
  terrain: TERRAIN_DEFINITIONS,
  resources: RESOURCE_DEFINITIONS,
  abundanceGrades: ABUNDANCE_GRADE_DEFINITIONS,
};

describe('definition registry', () => {
  it('loads the shipped definitions', () => {
    const registry = loadDefaultDefinitions();
    expect(registry.terrain.size).toBe(6);
    expect(registry.resources.size).toBe(4);
    expect(registry.terrain.get('water')?.constructionPolicy).toBe('none');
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
    ).toThrow(/resource #4 is invalid/);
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
