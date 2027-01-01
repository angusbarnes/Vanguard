import { distanceBetween, isMoving, tileCentre } from '@vanguard/game-engine';
import type { Army, OwnedBuilding } from '@vanguard/shared';
import { armyPosition, legOf, ownArmies } from './armies';
import { definitions } from './definitions';

/** The player's armies that stand beside a store, and can leave with a convoy (spec 8.10). */
export function armiesBeside(
  game: { armies: readonly Army[]; ownBuildings: readonly OwnedBuilding[] },
  storeId: string,
  now: number,
): Army[] {
  const store = game.ownBuildings.find((b) => b.id === storeId);
  if (!store) return [];
  const { interactionRange } = definitions.config.army;
  return ownArmies(game.armies)
    .map(({ army }) => army)
    .filter(
      (army) =>
        !army.battleId &&
        !army.bombarding &&
        !army.target &&
        !army.escortingConvoyId &&
        !isMoving(legOf(army), now) &&
        distanceBetween(armyPosition(army, now), tileCentre(store)) <= interactionRange + 1e-6,
    );
}
