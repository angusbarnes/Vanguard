import { isMoney } from '../assets/definitions';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * What may be traded, and when (spec 10). Who owns what, and the movement
 * itself, is the server's business.
 */

type Amounts = Readonly<Record<string, number>>;

/** One side of an offer, as far as the rules care about it. */
export interface TradeSide {
  /** Resources and items out of one store, and money out of one account. */
  goods: Amounts;
  /** Units by type. */
  units: Amounts;
  buildings: readonly string[];
  trophies: readonly string[];
}

export class TradeRuleError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const isEmptySide = ({ goods, units, buildings, trophies }: TradeSide): boolean =>
  Object.keys(goods).length + Object.keys(units).length + buildings.length + trophies.length === 0;

/** Checks what an offer is made of, before looking at who has any of it. */
export function checkTradeTerms(
  registry: DefinitionRegistry,
  offered: TradeSide,
  requested: TradeSide,
  /** Whether anyone can accept it. */
  open = false,
): void {
  const fail = (code: string, message: string) => {
    throw new TradeRuleError(code, message);
  };
  if (isEmptySide(offered)) fail('NOTHING_OFFERED', 'Offer something.');
  // A trophy is a memory of the battle its owner fought: it can be given, not asked for.
  if (requested.trophies.length > 0) {
    fail('TROPHY_NOT_REQUESTABLE', 'A trophy can be offered, but not asked for.');
  }
  // Only one player has a certain building.
  if (open && requested.buildings.length > 0) {
    fail('BUILDING_IN_OPEN_OFFER', 'Only an offer to one player can ask for buildings.');
  }
  for (const side of [offered, requested]) {
    for (const id of Object.keys(side.goods)) {
      if (!registry.resources.has(id) && !registry.items.has(id) && !isMoney(registry, id)) {
        fail('UNKNOWN_ASSET', `"${id}" is not a resource or item.`);
      }
    }
    for (const id of Object.keys(side.units)) {
      if (!registry.units.has(id)) fail('UNKNOWN_UNIT', `"${id}" is not a unit.`);
    }
    for (const list of [side.buildings, side.trophies]) {
      if (new Set(list).size !== list.length) {
        fail('LISTED_TWICE', 'Something is listed twice.');
      }
    }
  }
}

/** Why a building cannot change hands now; null if it can. */
export function transferRefusal(building: {
  finished: boolean;
  repairing: boolean;
  underAttack: boolean;
  /** Units taken from it are part of an open offer. */
  unitsInEscrow: boolean;
  /** There is money in it, which would go with it. */
  holdsMoney: boolean;
}): { code: string; message: string } | null {
  if (!building.finished) {
    return { code: 'BUILDING_NOT_READY', message: 'It is still under construction.' };
  }
  if (building.repairing) {
    return { code: 'BUILDING_UNDER_REPAIR', message: 'It is being repaired.' };
  }
  if (building.underAttack) {
    return { code: 'BUILDING_UNDER_ATTACK', message: 'It is under attack.' };
  }
  if (building.unitsInEscrow) {
    return {
      code: 'UNITS_IN_ESCROW',
      message: 'Units from it are part of an open offer. Cancel that first.',
    };
  }
  if (building.holdsMoney) {
    return {
      code: 'BANK_NOT_EMPTY',
      message: 'There is money in it. Move that to another account first.',
    };
  }
  return null;
}
