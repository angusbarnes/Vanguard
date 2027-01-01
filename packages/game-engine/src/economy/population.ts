import type { AssetAmounts, GameConfig } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { subtractUnits } from '../military/combat';
import { drawFrom, type Source } from './needs';

/**
 * People and their food (spec 7.5). Each house holds its own number of people,
 * which changes once per game hour. Keeping them per house means that they go
 * wherever the building goes: lost with it, or sold with it.
 */

export type PopulationRules = GameConfig['population'];

export interface Household {
  id: string;
  population: number;
  capacity: number;
  /** No newcomers move into a damaged house. */
  damaged: boolean;
}

/** How many people a house tries to hold after the coming hour. */
const targetOf = (rules: PopulationRules, house: Household): number =>
  house.damaged
    ? house.population
    : Math.min(house.capacity, house.population + rules.growthPerHour);

const foodFor = (rules: PopulationRules, people: number): number =>
  Math.ceil(people / rules.peoplePerFood);

/** What the houses would eat in the coming hour if there is enough. */
export const foodDemand = (rules: PopulationRules, houses: readonly Household[]): number =>
  houses.reduce((sum, h) => sum + foodFor(rules, targetOf(rules, h)), 0);

export interface Meal {
  /** People in each house afterwards, by house id. */
  people: Map<string, number>;
  eaten: number;
}

/** Finds food for a house, up to an amount, and returns how much there was. */
export type Serve = (house: Household, wanted: number) => number;

/**
 * One hour of eating. Houses are served in the order given, so that a shortage
 * empties the newest ones and leaves the others as they are. A house that gets
 * all it needs grows; one that does not loses people, but never more than the
 * food it did get can feed, nor faster than the rate of decline.
 */
export function feedHouseholds(
  rules: PopulationRules,
  houses: readonly Household[],
  serve: Serve,
): Meal {
  const people = new Map<string, number>();
  let total = 0;
  for (const house of houses) {
    const target = targetOf(rules, house);
    const eaten = serve(house, foodFor(rules, target));
    total += eaten;
    const fed = eaten * rules.peoplePerFood;
    people.set(
      house.id,
      fed >= target ? target : Math.max(fed, house.population - rules.declinePerHour, 0),
    );
  }
  return { people, eaten: total };
}

/** A meal, and what was taken for it from where. */
export interface ServedMeal extends Meal {
  taken: { accountId: string; amounts: AssetAmounts }[];
}

/**
 * The same with food from stores. Each house has its own, in the order in which
 * they are used. Where several eat from the same store, the first come first.
 */
export function feedFromStores(
  registry: DefinitionRegistry,
  houses: readonly Household[],
  /** By house id. */
  storesOf: ReadonlyMap<string, readonly Source[]>,
): ServedMeal {
  const rules = registry.config.population;
  /** What is left in each store that somebody has eaten from. */
  const left = new Map<string, Source['holds']>();
  const taken: ServedMeal['taken'] = [];
  const meal = feedHouseholds(rules, houses, (house, wanted) => {
    const stores = (storesOf.get(house.id) ?? []).map(({ accountId, holds }) => ({
      accountId,
      holds: left.get(accountId) ?? holds,
    }));
    const draw = drawFrom(registry, { [rules.eats]: wanted }, stores);
    for (const [accountId, amounts] of draw.taken) {
      taken.push({ accountId, amounts });
      const { holds } = stores.find((s) => s.accountId === accountId)!;
      left.set(accountId, subtractUnits(holds, amounts));
    }
    return wanted - (draw.missing[rules.eats] ?? 0);
  });
  return { ...meal, taken };
}
