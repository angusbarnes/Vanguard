import type { BuildingDefinition } from '@vanguard/shared';
import { isWorking, type AuraSite } from '../buildings/auras';
import type { DefinitionRegistry } from '../definitions/registry';
import type { UnitCounts } from './combat';
import { distanceBetween, tileCentre, type MapPoint } from './movement';

/** Finding out what others hide, and hiding it better (spec 12.7). */

export type Revealed = NonNullable<BuildingDefinition['reveals']>['what'][number];

/** Whether one of a player's buildings can see something of this kind at a point. */
export const canSee = (
  registry: DefinitionRegistry,
  /** All buildings of the player who looks. */
  own: readonly AuraSite[],
  what: Revealed,
  point: MapPoint,
  at: number,
): boolean =>
  own.some((b) => {
    const definition = registry.buildings.get(b.type);
    return (
      definition?.reveals?.what.includes(what) === true &&
      isWorking(definition, b, at) &&
      distanceBetween(tileCentre({ x: b.x, y: b.y }), point) <= definition.reveals.radius
    );
  });

/** What somebody else takes units for: decoys look like the real thing. */
export function asSeenByOthers(
  registry: DefinitionRegistry,
  units: UnitCounts,
): Record<string, number> {
  const seen: Record<string, number> = {};
  for (const [id, n] of Object.entries(units)) {
    const looks = registry.units.get(id)?.appearsAs ?? id;
    seen[looks] = (seen[looks] ?? 0) + n;
  }
  return seen;
}
