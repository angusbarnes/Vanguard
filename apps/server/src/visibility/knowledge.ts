import type { DbExecutor } from '@vanguard/db';
import {
  canSee,
  positionAt,
  tileCentre,
  type DefinitionRegistry,
  type MapPoint,
  type MovementLeg,
  type Revealed,
} from '@vanguard/game-engine';
import { loadBuildings, siteOf } from '../buildings/records';

/**
 * What a player may know about the world (spec 4.5). Everything that shows a
 * building, army, convoy or battle to a player asks here how much of it to
 * show, and nothing else decides that.
 *
 * - `everything`: it is their own.
 * - `inside`: what it is made of as well, because a radio tower listens in, or
 *   because they fought in the battle.
 * - `outside`: what anybody sees: where it is, whose it is and how large.
 * - `nothing`: not even that it is there. Nobody is kept from anything yet; the
 *   fog of war will be (transition plan, stage 7).
 */
export type Knowledge = 'everything' | 'inside' | 'outside' | 'nothing';

interface Owned {
  ownerPlayerId: string;
}

export interface Observer {
  playerId: string;
  building(building: Owned & { tileX: number; tileY: number }): Knowledge;
  army(army: Owned, leg: MovementLeg): Knowledge;
  convoy(convoy: Owned, leg: MovementLeg): Knowledge;
}

/** A player who looks at the world at a moment in game time (ms). Only inside a turn. */
export async function observerOf(
  definitions: DefinitionRegistry,
  db: DbExecutor,
  { worldId, playerId, now }: { worldId: string; playerId: string; now: number },
): Promise<Observer> {
  const towers = (await loadBuildings(db, { worldId, ownerPlayerId: playerId }))
    .filter((b) => definitions.buildings.get(b.buildingType)?.reveals)
    .map(siteOf);
  const judge = ({ ownerPlayerId }: Owned, what: Revealed, at: () => MapPoint): Knowledge => {
    if (ownerPlayerId === playerId) return 'everything';
    return towers.length > 0 && canSee(definitions, towers, what, at(), now) ? 'inside' : 'outside';
  };
  return {
    playerId,
    building: (b) => judge(b, 'garrisons', () => tileCentre({ x: b.tileX, y: b.tileY })),
    army: (a, leg) => judge(a, 'armies', () => positionAt(leg, now)),
    convoy: (c, leg) => judge(c, 'cargo', () => positionAt(leg, now)),
  };
}

/** The same for a battle, in progress or long over, by who took part in it. */
export const knowledgeOfBattle = (
  playerId: string,
  participants: readonly Owned[],
): Exclude<Knowledge, 'everything'> =>
  participants.some((p) => p.ownerPlayerId === playerId) ? 'inside' : 'outside';
