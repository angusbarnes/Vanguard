import { armySpeed, positionAt, type MapPoint, type MovementLeg } from '@vanguard/game-engine';
import type { Army, AssetBalances, ResearchResponse } from '@vanguard/shared';
import type { TileCoordinate } from './bridge';
import { definitions } from './definitions';

/** The player's own armies, which are the ones whose composition is known, by name. */
export const ownArmies = (armies: readonly Army[]) =>
  armies
    .flatMap((army) => (army.units ? [{ army, units: army.units }] : []))
    .sort((a, b) => a.army.name.localeCompare(b.army.name, undefined, { numeric: true }));

/** The way of an army, or of a convoy. */
export const legOf = ({
  start,
  destination,
  departureAt,
  arrivalAt,
}: Pick<Army, 'start' | 'destination' | 'departureAt' | 'arrivalAt'>): MovementLeg => ({
  start,
  destination,
  departureAt: Date.parse(departureAt),
  arrivalAt: Date.parse(arrivalAt),
});

export const armyPosition = (army: Army, now: number): MapPoint => positionAt(legOf(army), now);

export const tileOf = (point: MapPoint): TileCoordinate => ({
  x: Math.floor(point.x),
  y: Math.floor(point.y),
});

export const formatTile = ({ x, y }: TileCoordinate) => `(${x}, ${y})`;

/** Speed in tiles per game hour if the order were given now; the server has the last word. */
export const speedOf = (
  units: AssetBalances,
  research: ResearchResponse | null,
  now: number,
  outOfFuel = false,
): number =>
  armySpeed(
    definitions,
    units,
    (research?.completed ?? []).map((c) => ({
      researchId: c.researchId,
      completedAt: Date.parse(c.completedAt),
    })),
    now,
    outOfFuel,
  );
