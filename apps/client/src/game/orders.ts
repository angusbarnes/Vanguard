import { strikeDamage, type MapPoint } from '@vanguard/game-engine';
import type { Army, AssetBalances, PublicBuilding } from '@vanguard/shared';
import { tileOf } from './armies';
import { buildingDefinition, buildingName, definitions } from './definitions';

/** What sending an army to a place on the map means. */
export type DestinationOrder =
  { type: 'move' } | { type: 'station' | 'attack'; building: PublicBuilding };

/**
 * An own garrison means going inside, and another player's building means
 * attacking it. An army in a battle can only go away, not start an attack.
 */
export function orderFor(
  army: Army,
  destination: MapPoint,
  worldBuildings: readonly PublicBuilding[],
): DestinationOrder {
  const tile = tileOf(destination);
  const building = worldBuildings.find((b) => b.x === tile.x && b.y === tile.y);
  if (!building) return { type: 'move' };
  if (building.ownerId !== army.ownerId) {
    return army.battleId ? { type: 'move' } : { type: 'attack', building };
  }
  return building.status === 'active' && buildingDefinition(building.buildingType)?.garrison
    ? { type: 'station', building }
    : { type: 'move' };
}

/** "Bob's Mine (3, 4)", or without the owner for the player's own. */
export function describeBuilding(b: PublicBuilding, playerId: string): string {
  const name = `${b.name ?? buildingName(b.buildingType)} (${b.x}, ${b.y})`;
  return b.ownerId === playerId ? name : `${b.ownerName}'s ${name}`;
}

/** Game time (ms) until the building falls if nobody interferes; null if the army is too weak. */
export function siegeDuration(units: AssetBalances, building: PublicBuilding): number | null {
  const fortified = buildingDefinition(building.buildingType)?.fortified === true;
  const damage = strikeDamage(definitions, units, fortified);
  if (damage === 0) return null;
  return Math.ceil(building.health / damage) * definitions.config.siege.strikeMinutes * 60_000;
}
