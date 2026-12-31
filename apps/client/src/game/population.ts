import { foodDemand, populationOf } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { buildingDefinition, definitions } from './definitions';

/** The people of a player and what they eat, from their own buildings (spec 7.5). */
export function populationSummary(own: readonly OwnedBuilding[]) {
  const houses = own.flatMap((b) => {
    const housing = buildingDefinition(b.buildingType)?.housing;
    return housing && b.status === 'active'
      ? [
          {
            id: b.id,
            population: b.population,
            capacity: housing.capacity,
            damaged: b.damagedAt !== null,
          },
        ]
      : [];
  });
  return {
    houses: houses.length,
    people: populationOf(houses),
    room: houses.reduce((sum, h) => sum + h.capacity, 0),
    foodPerHour: foodDemand(definitions.config.population, houses),
  };
}
