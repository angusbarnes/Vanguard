import type { BuildingDefinition, DepositRef } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { isWithinRadius, isWithinSteps, type TilePosition } from './range';

/** A deposit near the target tile. */
export interface CandidateDeposit extends DepositRef {
  abundanceGradeId: string;
  /** Another building already works this deposit. */
  inUse: boolean;
}

export interface PlacementInput {
  definition: BuildingDefinition;
  /** The target tile, or null if the coordinates are outside the world. */
  tile: (TilePosition & { terrainId: string }) | null;
  tileOccupied: boolean;
  /** The deposit the player chose to work, if any. */
  chosenDeposit: DepositRef | null;
  /** Deposits on or around the target tile. */
  deposits: readonly CandidateDeposit[];
  /** Active capitals belonging to other players. */
  rivalCapitals: readonly (TilePosition & { protectionRadius: number })[];
}

export type PlacementErrorCode =
  | 'TILE_NOT_FOUND'
  | 'TERRAIN_NOT_ALLOWED'
  | 'DEPOSIT_REQUIRED'
  | 'DEPOSIT_NOT_AVAILABLE'
  | 'DEPOSIT_IN_USE'
  | 'TILE_OCCUPIED'
  | 'PROTECTED_BY_CAPITAL';

export type PlacementResult =
  { ok: true } | { ok: false; code: PlacementErrorCode; message: string };

const fail = (code: PlacementErrorCode, message: string): PlacementResult => ({
  ok: false,
  code,
  message,
});

/** Deposits this building type could work from a tile, whether or not they are in use. */
export function workableDeposits<T extends DepositRef>(
  definition: BuildingDefinition,
  tile: TilePosition,
  deposits: readonly T[],
): T[] {
  const rule = definition.placement.deposit;
  if (!rule) return [];
  return deposits.filter(
    (d) => rule.resources.includes(d.resourceId) && isWithinSteps(d, tile, rule.range),
  );
}

/**
 * Placement rules (spec 6.5), except for affordability, which the ledger
 * enforces when the cost is debited.
 */
export function validatePlacement(
  input: PlacementInput,
  registry: DefinitionRegistry,
): PlacementResult {
  const { definition, tile, chosenDeposit } = input;
  if (!tile) return fail('TILE_NOT_FOUND', 'That tile is outside the world.');

  const terrain = registry.terrain.get(tile.terrainId);
  if (
    !terrain ||
    terrain.constructionPolicy === 'none' ||
    !definition.placement.terrain.includes(terrain.id)
  ) {
    return fail(
      'TERRAIN_NOT_ALLOWED',
      `A ${definition.name.toLowerCase()} cannot be built on ${terrain?.name.toLowerCase() ?? 'this terrain'}.`,
    );
  }

  if (input.tileOccupied) return fail('TILE_OCCUPIED', 'There is already a building here.');

  if (definition.placement.deposit) {
    const workable = workableDeposits(definition, tile, input.deposits);
    if (workable.length === 0) {
      return fail('DEPOSIT_NOT_AVAILABLE', 'There is no suitable resource deposit here.');
    }
    if (!chosenDeposit) return fail('DEPOSIT_REQUIRED', 'Choose which deposit to work.');
    const match = workable.find(
      (d) =>
        d.x === chosenDeposit.x &&
        d.y === chosenDeposit.y &&
        d.resourceId === chosenDeposit.resourceId,
    );
    if (!match) return fail('DEPOSIT_NOT_AVAILABLE', 'That deposit is not within reach.');
    if (match.inUse) return fail('DEPOSIT_IN_USE', 'Another building already works that deposit.');
  }

  if (input.rivalCapitals.some((c) => isWithinRadius(c, tile, c.protectionRadius))) {
    return fail('PROTECTED_BY_CAPITAL', "This land is protected by another player's capital.");
  }
  return { ok: true };
}
