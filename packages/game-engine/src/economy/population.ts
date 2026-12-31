import type { GameConfig } from '@vanguard/shared';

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
