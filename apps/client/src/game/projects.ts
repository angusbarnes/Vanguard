import { builderCount, nextProjectStart } from '@vanguard/game-engine';
import type { OwnedBuilding, PublicBuilding } from '@vanguard/shared';
import { definitions } from './definitions';

/** Construction or repairs of a building. Times are game time in ms. */
export interface BuildingProject {
  building: PublicBuilding;
  kind: 'construction' | 'repair';
  /** In the future while it waits for a builder. */
  startsAt: number;
  completesAt: number;
}

/** The projects of these buildings that are not finished at `now`. */
export function projectsOf(buildings: readonly PublicBuilding[], now: number): BuildingProject[] {
  return buildings
    .flatMap((building): BuildingProject[] => [
      ...(building.status === 'under_construction'
        ? [
            {
              building,
              kind: 'construction' as const,
              startsAt: Date.parse(building.constructionStartedAt),
              completesAt: Date.parse(building.constructionCompletesAt),
            },
          ]
        : []),
      ...(building.repairStartedAt && building.repairCompletesAt
        ? [
            {
              building,
              kind: 'repair' as const,
              startsAt: Date.parse(building.repairStartedAt),
              completesAt: Date.parse(building.repairCompletesAt),
            },
          ]
        : []),
    ])
    .filter((p) => p.completesAt > now);
}

/** What a player's builders are doing, and how long a new project would have to wait. */
export function builderStatus(own: readonly OwnedBuilding[], now: number) {
  const projects = projectsOf(own, now);
  const busy = projects.filter((p) => p.startsAt <= now).length;
  const builders = builderCount(
    definitions,
    own.map((b) => ({
      type: b.buildingType,
      activeFrom: Date.parse(b.constructionCompletesAt),
      damagedAt: b.damagedAt === null ? null : Date.parse(b.damagedAt),
      population: b.population,
    })),
    now,
  );
  return {
    builders,
    busy,
    waiting: projects.length - busy,
    wait:
      nextProjectStart(
        projects.map((p) => p.completesAt),
        now,
        builders,
      ) - now,
  };
}
