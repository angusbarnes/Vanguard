import { describe, expect, it } from 'vitest';
import {
  ABUNDANCE_GRADE_DEFINITIONS,
  ARMY_NAMES,
  ARMY_TIER_DEFINITIONS,
  BATTLE_NAMES,
  BUILDING_DEFINITIONS,
  GAME_CONFIG,
  ITEM_DEFINITIONS,
  RECIPE_DEFINITIONS,
  RESEARCH_DEFINITIONS,
  RESOURCE_DEFINITIONS,
  TAG_DEFINITIONS,
  TERRAIN_DEFINITIONS,
  TROPHY_DEFINITIONS,
  UNIT_DEFINITIONS,
  type BuildingDefinition,
  type RecipeDefinition,
  type ResearchDefinition,
} from '@vanguard/shared';
import { createDefinitionRegistry, DefinitionValidationError } from './registry';
import { loadDefaultDefinitions } from './defaults';

const base = {
  terrain: TERRAIN_DEFINITIONS,
  resources: RESOURCE_DEFINITIONS,
  abundanceGrades: ABUNDANCE_GRADE_DEFINITIONS,
  items: ITEM_DEFINITIONS,
  tags: TAG_DEFINITIONS,
  units: UNIT_DEFINITIONS,
  buildings: BUILDING_DEFINITIONS,
  recipes: RECIPE_DEFINITIONS,
  research: RESEARCH_DEFINITIONS,
  trophies: TROPHY_DEFINITIONS,
  battleNames: BATTLE_NAMES,
  armyTiers: ARMY_TIER_DEFINITIONS,
  armyNames: ARMY_NAMES,
  config: GAME_CONFIG,
};

/** For sets that leave out the buildings that the other tags are on. */
const goodsTags = TAG_DEFINITIONS.filter((t) => t.id === 'food' || t.id === 'animal_feed');

describe('definition registry', () => {
  it('loads the shipped definitions', () => {
    const registry = loadDefaultDefinitions();
    expect(registry.terrain.size).toBe(6);
    expect(registry.resources.size).toBe(12);
    expect(registry.terrain.get('water')?.constructionPolicy).toBe('restricted');
    expect(registry.terrain.get('mountains')?.constructionPolicy).toBe('restricted');
    expect(registry.terrain.get('forest')?.naturalResources).toContain('wood');
  });

  it('rejects battle names that use unknown words', () => {
    const battleNames = { ...BATTLE_NAMES, patterns: ['War of {fruit}'] };
    expect(() => createDefinitionRegistry({ ...base, battleNames })).toThrow(
      /uses unknown words "fruit"/,
    );
  });

  it('rejects army tiers that leave gaps or cannot be named', () => {
    const [team, squad, ...rest] = ARMY_TIER_DEFINITIONS;
    const load = (...armyTiers: (typeof base.armyTiers)[number][]) =>
      createDefinitionRegistry({ ...base, armyTiers });
    expect(() => load()).toThrow(/first army tier must start at 1/);
    expect(() => load(squad)).toThrow(/first army tier must start at 1/);
    expect(() => load(team, ...rest, squad)).toThrow(/"squad" must be larger/);
    const nameless = { ...team, patterns: ['{fruit} {tier}'] };
    expect(() => load(nameless as never)).toThrow(/uses unknown words "fruit"/);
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
      landCost: 1,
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
      createDefinitionRegistry({
        ...base,
        tags: goodsTags,
        recipes: [],
        buildings: [{ ...mine, ...change }],
      });

    expect(withMine({})).not.toThrow();
    expect(withMine({ id: 'iron' })).toThrow(/same id as a resource/);
    // No shipped terrain forbids all building, so add one that does.
    const lava = {
      id: 'lava',
      name: 'Lava',
      description: '',
      constructionPolicy: 'none' as const,
      landCost: 1,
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
      /unknown resource or item "unobtainium"/,
    );
    const costing = (cost: Record<string, number>) =>
      withMine({ construction: { ...mine.construction, cost } });
    expect(costing({ wood: 10, engines: 2, coins: 50 })).not.toThrow();
    expect(costing({ infantry: 1 })).toThrow(/cannot cost unit "infantry"/);
    const storing = (storage: BuildingDefinition['storage']) => withMine({ storage });
    expect(storing({ capacity: 5, collects: false, supplies: false })).not.toThrow();
    expect(storing({ capacity: 5, collects: true, supplies: false })).toThrow(/needs a radius/);
    expect(withMine({ production: { baseRatePerHour: { iron: 10 }, storageHours: 12 } })).toThrow(
      /exactly the resources it extracts/,
    );
  });

  it('keeps one id space for everything that can be owned', () => {
    const fuel = { id: 'iron', name: 'Iron again', description: '' };
    expect(() => createDefinitionRegistry({ ...base, items: [...ITEM_DEFINITIONS, fuel] })).toThrow(
      /item "iron" has the same id as a resource/,
    );
  });

  it('rejects recipes that could never work', () => {
    const tank: RecipeDefinition = RECIPE_DEFINITIONS[1];
    const withRecipe = (change: Partial<RecipeDefinition>) => () =>
      createDefinitionRegistry({ ...base, recipes: [{ ...tank, ...change }] });

    expect(withRecipe({})).not.toThrow();
    expect(withRecipe({ madeAt: ['smithy'] })).toThrow(/unknown building "smithy"/);
    expect(withRecipe({ inputs: { mithril: 1 } })).toThrow(/unknown resource, item or unit/);
    expect(withRecipe({ outputs: { mine: 1 } })).toThrow(/unknown resource, item or unit "mine"/);
    expect(withRecipe({ outputs: {} })).toThrow(/makes nothing/);
    expect(withRecipe({ inputs: { infantry: 1 } })).toThrow(/cannot use unit "infantry"/);
    expect(withRecipe({ requiresResearch: 'magic' })).toThrow(/unknown research "magic"/);
  });

  it('rejects research that could never be started or does nothing sensible', () => {
    const mining: ResearchDefinition = RESEARCH_DEFINITIONS[0];
    const withMining = (change: Partial<ResearchDefinition>) => () =>
      createDefinitionRegistry({
        ...base,
        research: RESEARCH_DEFINITIONS.map((r) => (r.id === mining.id ? { ...r, ...change } : r)),
      });

    expect(withMining({ prerequisites: ['alchemy'] })).toThrow(/unknown prerequisite "alchemy"/);
    // Deep Mining already depends on this one.
    expect(withMining({ prerequisites: ['deep_mining'] })).toThrow(/is its own prerequisite/);
    expect(withMining({ cost: { iron: 5, coins: 20, engines: 1 } })).not.toThrow();
    expect(withMining({ cost: { mithril: 1 } })).toThrow(/unknown resource or item "mithril"/);
    expect(withMining({ cost: { infantry: 1 } })).toThrow(/cannot cost unit "infantry"/);
    expect(withMining({ productionBonus: { resources: ['fuel'], percent: 5 } })).toThrow(
      /unknown resource "fuel"/,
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

describe('special abilities of buildings', () => {
  const load = (change: Partial<BuildingDefinition>) => {
    const [first, ...rest] = BUILDING_DEFINITIONS;
    return () =>
      createDefinitionRegistry({
        ...base,
        buildings: [{ ...first, ...change } as BuildingDefinition, ...rest],
      });
  };
  const aura = (on: string) => ({
    auras: [{ stat: 'production' as const, percent: 5, radius: 2, on: [on] }],
  });

  it('must refer to things that exist', () => {
    expect(load(aura('#industry'))).not.toThrow();
    expect(load(aura('castle'))).toThrow(/aura on unknown building "castle"/);
    // Tags are for goods or for buildings, and each needs the right kind.
    expect(load(aura('#food'))).toThrow(/aura on unknown building "#food"/);
    expect(load({ upkeep: { '#food': 1 } })).not.toThrow();
    expect(load({ upkeep: { '#industry': 1 } })).toThrow(/needs unknown "#industry"/);
    expect(load({ exhibits: { capacity: 1, incomePerDayEach: { fame: 1 } } })).toThrow(
      /gives unknown "fame"/,
    );
  });
});
