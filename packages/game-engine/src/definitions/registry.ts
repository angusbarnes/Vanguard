import {
  abundanceGradeDefinitionSchema,
  armyNamesSchema,
  armyTierDefinitionSchema,
  battleNamesSchema,
  buildingDefinitionSchema,
  gameConfigSchema,
  itemDefinitionSchema,
  recipeDefinitionSchema,
  researchDefinitionSchema,
  resourceDefinitionSchema,
  tagDefinitionSchema,
  terrainDefinitionSchema,
  trophyDefinitionSchema,
  unitDefinitionSchema,
  type AbundanceGradeDefinition,
  type ArmyNames,
  type ArmyTierDefinition,
  type BattleNames,
  type BuildingDefinition,
  type GameConfig,
  type ItemDefinition,
  type RecipeDefinition,
  type ResearchDefinition,
  type ResourceDefinition,
  type TagDefinition,
  type TerrainDefinition,
  type TrophyDefinition,
  type UnitDefinition,
} from '@vanguard/shared';

/** The set of raw definitions the engine operates on. */
export interface DefinitionSet {
  terrain: readonly TerrainDefinition[];
  resources: readonly ResourceDefinition[];
  abundanceGrades: readonly AbundanceGradeDefinition[];
  items: readonly ItemDefinition[];
  tags: readonly TagDefinition[];
  units: readonly UnitDefinition[];
  buildings: readonly BuildingDefinition[];
  recipes: readonly RecipeDefinition[];
  research: readonly ResearchDefinition[];
  trophies: readonly TrophyDefinition[];
  battleNames: BattleNames;
  /** From the smallest to the largest. */
  armyTiers: readonly ArmyTierDefinition[];
  armyNames: ArmyNames;
  config: GameConfig;
}

/**
 * A category, with the ids of the goods in it, in the order of their definitions,
 * and of the types of building.
 */
export interface Tag extends TagDefinition {
  members: readonly string[];
  buildings: readonly string[];
}

/** Validated, indexed definitions. Rules look definitions up here by id. */
export interface DefinitionRegistry {
  terrain: ReadonlyMap<string, TerrainDefinition>;
  resources: ReadonlyMap<string, ResourceDefinition>;
  abundanceGrades: ReadonlyMap<string, AbundanceGradeDefinition>;
  items: ReadonlyMap<string, ItemDefinition>;
  tags: ReadonlyMap<string, Tag>;
  units: ReadonlyMap<string, UnitDefinition>;
  buildings: ReadonlyMap<string, BuildingDefinition>;
  recipes: ReadonlyMap<string, RecipeDefinition>;
  research: ReadonlyMap<string, ResearchDefinition>;
  trophies: ReadonlyMap<string, TrophyDefinition>;
  battleNames: BattleNames;
  /** From the smallest to the largest. */
  armyTiers: readonly ArmyTierDefinition[];
  armyNames: ArmyNames;
  config: GameConfig;
}

export class DefinitionValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid game definitions:\n- ${issues.join('\n- ')}`);
    this.name = 'DefinitionValidationError';
  }
}

/**
 * Validates every definition against its schema, checks for duplicate ids and
 * dangling cross-references, then indexes them by id.
 *
 * Runs at server/worker start-up so a bad data edit fails fast instead of
 * surfacing as a confusing rule error later.
 */
export function createDefinitionRegistry(set: DefinitionSet): DefinitionRegistry {
  const issues: string[] = [];

  const terrain = indexById('terrain', set.terrain, terrainDefinitionSchema, issues);
  const resources = indexById('resource', set.resources, resourceDefinitionSchema, issues);
  const abundanceGrades = indexById(
    'abundance grade',
    set.abundanceGrades,
    abundanceGradeDefinitionSchema,
    issues,
  );

  for (const t of terrain.values()) {
    for (const resourceId of t.naturalResources) {
      if (!resources.has(resourceId)) {
        issues.push(`terrain "${t.id}" references unknown resource "${resourceId}"`);
      }
    }
  }

  const ranks = new Set<number>();
  for (const grade of abundanceGrades.values()) {
    if (ranks.has(grade.rank)) {
      issues.push(`abundance grade rank ${grade.rank} is used more than once`);
    }
    ranks.add(grade.rank);
  }

  // Otherwise a player could buy just before a price step and sell right after it (spec 10.6).
  for (const { id, market } of resources.values()) {
    if (market && market.spread <= set.config.market.maxStepPercent / 100) {
      issues.push(`the spread of "${id}" must be larger than a price step`);
    }
  }

  const items = indexById('item', set.items, itemDefinitionSchema, issues);
  const { currency } = set.config.money;
  const units = indexById('unit', set.units, unitDefinitionSchema, issues);
  const buildings = indexById('building', set.buildings, buildingDefinitionSchema, issues);
  for (const b of buildings.values()) issues.push(...checkBuilding(b, terrain, resources));
  for (const b of buildings.values()) {
    const where = `building "${b.id}"`;
    issues.push(...checkCost(where, b.construction.cost, { resources, items, units, currency }));
  }
  for (const b of buildings.values()) {
    const required = b.construction.requiresBuilding;
    if (required && !buildings.has(required)) {
      issues.push(`building "${b.id}" requires unknown building "${required}"`);
    }
  }

  const goods = [...resources.values(), ...items.values()];
  const tags = new Map<string, Tag>(
    [...indexById('tag', set.tags, tagDefinitionSchema, issues).values()].map((t) => [
      t.id,
      {
        ...t,
        members: goods.filter((g) => g.tags?.includes(t.id)).map((g) => g.id),
        buildings: [...buildings.values()].filter((b) => b.tags?.includes(t.id)).map((b) => b.id),
      },
    ]),
  );
  for (const g of [...goods, ...buildings.values()]) {
    for (const tag of g.tags ?? []) {
      if (!tags.has(tag)) issues.push(`"${g.id}" has unknown tag "${tag}"`);
    }
  }
  for (const t of tags.values()) {
    if (t.members.length + t.buildings.length === 0) issues.push(`tag "${t.id}" is on nothing`);
  }
  for (const b of buildings.values()) {
    issues.push(...checkAbilities(b, { buildings, resources, items, tags, currency }));
  }
  for (const u of units.values()) {
    if (u.appearsAs && !units.has(u.appearsAs)) {
      issues.push(`unit "${u.id}" appears as unknown unit "${u.appearsAs}"`);
    }
  }

  const trophies = indexById('trophy', set.trophies, trophyDefinitionSchema, issues);
  if (trophies.size === 0) issues.push('there must be at least one trophy');

  // Everything ownable is an asset, and assets share one id space.
  const kindOf = new Map<string, string>();
  for (const [kind, ids] of [
    ['resource', resources.keys()],
    ['item', items.keys()],
    ['unit', units.keys()],
    ['building', buildings.keys()],
    ['trophy', trophies.keys()],
    ['currency', [currency]],
  ] as const) {
    for (const id of ids) {
      const other = kindOf.get(id);
      if (other) issues.push(`${kind} "${id}" has the same id as a ${other}`);
      else kindOf.set(id, kind);
    }
  }
  const isFungible = (id: string) => resources.has(id) || items.has(id) || units.has(id);

  const research = indexById('research', set.research, researchDefinitionSchema, issues);
  for (const r of research.values()) {
    issues.push(...checkResearch(r, research, resources));
    issues.push(...checkCost(`research "${r.id}"`, r.cost, { resources, items, units, currency }));
  }
  for (const b of buildings.values()) {
    const required = b.construction.requiresResearch;
    if (required && !research.has(required)) {
      issues.push(`building "${b.id}" requires unknown research "${required}"`);
    }
  }

  const recipes = indexById('recipe', set.recipes, recipeDefinitionSchema, issues);
  for (const r of recipes.values()) {
    const where = `recipe "${r.id}"`;
    for (const id of r.madeAt) {
      if (!buildings.has(id)) issues.push(`${where} references unknown building "${id}"`);
    }
    for (const id of [...Object.keys(r.inputs), ...Object.keys(r.outputs)]) {
      if (!isFungible(id) && !isKnownTag(id, tags))
        issues.push(`${where} references unknown resource, item or unit "${id}"`);
    }
    for (const id of Object.keys(r.outputs)) {
      if (isKnownTag(id, tags)) issues.push(`${where} cannot make a tag, "${id}"`);
    }
    // Inputs come from the player's central inventory, which never holds units.
    for (const id of Object.keys(r.inputs)) {
      if (units.has(id)) issues.push(`${where} cannot use unit "${id}" as an input`);
    }
    if (Object.keys(r.outputs).length === 0) issues.push(`${where} makes nothing`);
    if (r.requiresResearch !== null && !research.has(r.requiresResearch)) {
      issues.push(`${where} requires unknown research "${r.requiresResearch}"`);
    }
  }

  issues.push(...checkBattleNames(set.battleNames));
  const armyTiers = indexById('army tier', set.armyTiers, armyTierDefinitionSchema, issues);
  issues.push(...checkArmyNames([...armyTiers.values()], set.armyNames));

  const config = gameConfigSchema.safeParse(set.config);
  if (!config.success) issues.push(`game config is invalid: ${config.error.message}`);
  const { min, max } = set.config.convoy.scheduleMinutes;
  if (min > max) issues.push('convoys must be able to leave at least every `scheduleMinutes.max`');
  for (const id of Object.keys(set.config.startingGrant)) {
    if (!resources.has(id)) issues.push(`starting grant references unknown resource "${id}"`);
  }
  for (const building of buildings.values()) {
    if (building.tradeOrders && !building.trading) {
      issues.push(`building "${building.id}" takes trade orders without being able to trade`);
    }
  }
  const salvaged = [
    ...Object.keys(set.config.salvage.yields),
    ...[...buildings.values()].flatMap((b) => Object.keys(b.construction.salvage?.yields ?? {})),
  ];
  for (const id of salvaged) {
    if (!resources.has(id) && !items.has(id)) {
      issues.push(`salvage yields unknown resource or item "${id}"`);
    }
  }
  const food = set.config.population.eats;
  if (!resources.has(food) && !items.has(food) && !isKnownTag(food, tags)) {
    issues.push(`people cannot eat unknown "${food}"`);
  }

  if (issues.length > 0) {
    throw new DefinitionValidationError(issues);
  }

  return {
    terrain,
    resources,
    abundanceGrades,
    items,
    tags,
    units,
    buildings,
    recipes,
    research,
    trophies,
    battleNames: set.battleNames,
    armyTiers: [...armyTiers.values()],
    armyNames: set.armyNames,
    config: set.config,
  };
}

/** Whether this is a tag for goods with its `#`, rather than the id of an asset. */
const isKnownTag = (id: string, tags: ReadonlyMap<string, Tag>) =>
  id.startsWith('#') && (tags.get(id.slice(1))?.members.length ?? 0) > 0;

/** References in the special abilities of a building (spec 7.6). */
function checkAbilities(
  b: BuildingDefinition,
  known: {
    buildings: ReadonlyMap<string, BuildingDefinition>;
    resources: ReadonlyMap<string, ResourceDefinition>;
    items: ReadonlyMap<string, ItemDefinition>;
    tags: ReadonlyMap<string, Tag>;
    currency: string;
  },
): string[] {
  const issues: string[] = [];
  const where = `building "${b.id}"`;
  const isGood = (id: string) => known.resources.has(id) || known.items.has(id);
  const isPay = (id: string) => isGood(id) || id === known.currency;
  for (const id of Object.keys(b.upkeep ?? {})) {
    if (!isPay(id) && !isKnownTag(id, known.tags)) issues.push(`${where} needs unknown "${id}"`);
  }
  if (b.recycles && !b.storage) issues.push(`${where} recycles, but has no storage`);
  for (const id of Object.keys(b.recovers?.gives ?? {})) {
    if (!isGood(id)) issues.push(`${where} gives unknown "${id}"`);
  }
  for (const id of Object.keys(b.exhibits?.incomePerDayEach ?? {})) {
    if (!isPay(id)) issues.push(`${where} gives unknown "${id}"`);
  }
  for (const id of (b.auras ?? []).flatMap((a) => a.on ?? [])) {
    const isTarget = id.startsWith('#')
      ? (known.tags.get(id.slice(1))?.buildings.length ?? 0) > 0
      : known.buildings.has(id);
    if (!isTarget) issues.push(`${where} has an aura on unknown building "${id}"`);
  }
  return issues;
}

function checkBattleNames(names: BattleNames): string[] {
  const parsed = battleNamesSchema.safeParse(names);
  if (!parsed.success) return [`battle names are invalid: ${parsed.error.message}`];
  return checkPatterns('battle', parsed.data.patterns, Object.keys(parsed.data.words));
}

function checkArmyNames(tiers: readonly ArmyTierDefinition[], names: ArmyNames): string[] {
  const parsed = armyNamesSchema.safeParse(names);
  if (!parsed.success) return [`army names are invalid: ${parsed.error.message}`];
  const known = ['tier', 'ordinal', ...Object.keys(parsed.data.words)];
  return [
    ...(tiers[0]?.minSize === 1 ? [] : ['the first army tier must start at 1 unit']),
    ...tiers
      .filter((t, i) => t.minSize <= (tiers[i - 1]?.minSize ?? 0))
      .map((t) => `army tier "${t.id}" must be larger than the one before it`),
    ...tiers.flatMap((t) => checkPatterns('army', t.patterns, known)),
  ];
}

const checkPatterns = (
  kind: string,
  patterns: readonly string[],
  known: readonly string[],
): string[] =>
  patterns.flatMap((pattern) =>
    [...pattern.matchAll(/\{(\w+)\}/g)]
      .filter(([, list]) => !known.includes(list ?? ''))
      .map(([, list]) => `${kind} name "${pattern}" uses unknown words "${list}"`),
  );

/**
 * A price can be any mixture of resources, items and money. Not
 * units, because they are in garrisons and armies and never in the inventory
 * that prices are paid from.
 */
function checkCost(
  where: string,
  cost: Readonly<Record<string, number>>,
  known: Record<'resources' | 'items' | 'units', ReadonlyMap<string, unknown>> & {
    currency: string;
  },
): string[] {
  return Object.keys(cost)
    .filter((id) => !known.resources.has(id) && !known.items.has(id) && id !== known.currency)
    .map((id) =>
      known.units.has(id)
        ? `${where} cannot cost unit "${id}"`
        : `${where} costs unknown resource or item "${id}"`,
    );
}

function checkResearch(
  r: ResearchDefinition,
  research: ReadonlyMap<string, ResearchDefinition>,
  resources: ReadonlyMap<string, ResourceDefinition>,
): string[] {
  const issues: string[] = [];
  const where = `research "${r.id}"`;
  for (const id of r.productionBonus?.resources ?? []) {
    if (!resources.has(id)) issues.push(`${where} references unknown resource "${id}"`);
  }
  for (const id of r.prerequisites) {
    if (!research.has(id)) issues.push(`${where} has unknown prerequisite "${id}"`);
  }
  // Walk everything this depends on; arriving back here means it can never start.
  const seen = new Set<string>();
  const queue = [...r.prerequisites];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (id === r.id) {
      issues.push(`${where} is its own prerequisite`);
      break;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(research.get(id)?.prerequisites ?? []));
  }
  return issues;
}

function checkBuilding(
  b: BuildingDefinition,
  terrain: ReadonlyMap<string, TerrainDefinition>,
  resources: ReadonlyMap<string, ResourceDefinition>,
): string[] {
  const issues: string[] = [];
  const where = `building "${b.id}"`;

  for (const id of b.placement.terrain) {
    const t = terrain.get(id);
    if (!t) issues.push(`${where} references unknown terrain "${id}"`);
    else if (t.constructionPolicy === 'none') {
      issues.push(`${where} lists terrain "${id}", where nothing can be built`);
    }
  }
  const worked = b.placement.deposit?.resources ?? [];
  const produced = Object.keys(b.production?.baseRatePerHour ?? {});
  const amounts = [b.incomePerDay, b.production?.seasonal?.yields].flatMap((a) =>
    Object.keys(a ?? {}),
  );
  for (const id of new Set([...worked, ...produced, ...amounts])) {
    if (!resources.has(id)) issues.push(`${where} references unknown resource "${id}"`);
  }
  // What works a deposit puts out whatever that holds, so the lists must agree. What
  // works none, such as a farm, makes one of those listed, as its owner chooses.
  if (b.placement.deposit) {
    if ([...worked].sort().join() !== [...produced].sort().join()) {
      issues.push(`${where} must have a production rate for exactly the resources it extracts`);
    }
  } else if (b.production && produced.length === 0) {
    issues.push(`${where} produces nothing`);
  }
  return issues;
}

interface Parser<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
}

function indexById<T extends { id: string }>(
  kind: string,
  items: readonly T[],
  schema: Parser<T>,
  issues: string[],
): Map<string, T> {
  const map = new Map<string, T>();
  items.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (!result.success) {
      issues.push(`${kind} #${index} is invalid: ${result.error.message}`);
      return;
    }
    if (map.has(result.data.id)) {
      issues.push(`duplicate ${kind} id "${result.data.id}"`);
      return;
    }
    map.set(result.data.id, result.data);
  });
  return map;
}
