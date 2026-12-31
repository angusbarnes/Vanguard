import type { BuildingDefinition } from '@vanguard/shared';

/** What a building with trophies on display earns in a game day (spec 8.12). */
export const exhibitIncome = (
  { exhibits }: BuildingDefinition,
  trophies: number,
): Record<string, number> =>
  exhibits && trophies > 0
    ? Object.fromEntries(
        Object.entries(exhibits.incomePerDayEach).map(([id, n]) => [
          id,
          n * Math.min(trophies, exhibits.capacity),
        ]),
      )
    : {};
