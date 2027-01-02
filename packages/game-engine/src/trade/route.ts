import type { DefinitionRegistry } from '../definitions/registry';
import { takesGoods } from '../military/convoys';
import { distanceBetween, type MapPoint } from '../military/movement';
import type { BuildingState } from '../military/simulation';

/** How traded goods get to their new owner (spec 10.5). */
export interface DeliveryRequest {
  giver: string;
  receiver: string;
  /** Where the goods are, if they are in a store of their own. Null for the main inventory. */
  from: MapPoint | null;
  /** The store that the receiver has chosen, if any. */
  toBuildingId: string | null;
  /** Buildings that change hands in the same trade, so nothing should go there. */
  leaving: ReadonlySet<string>;
}

/**
 * The way from the giver to the receiver. The main inventory is wherever there is
 * a capital, so the closest pair is chosen. A giver without a capital sends the
 * goods from their trading post; a receiver without one gets them in a warehouse.
 * Null if there is no way to go, because one of them has no place anywhere.
 */
export function deliveryRoute(
  registry: DefinitionRegistry,
  buildings: readonly BuildingState[],
  { giver, receiver, from, toBuildingId, leaving }: DeliveryRequest,
  now: number,
): { from: MapPoint; to: BuildingState } | null {
  const definitionOf = (b: BuildingState) => registry.buildings.get(b.type);
  const isCapital = (b: BuildingState) => b.activeFrom <= now && !!definitionOf(b)?.effects;
  const kept = buildings.filter(
    (b) => b.ownerId === receiver && takesGoods({ registry }, b, now) && !leaving.has(b.id),
  );
  // A trading post takes what it has ordered itself (spec 10.7), though it is no store.
  const chosen = buildings.filter(
    (b) =>
      b.id === toBuildingId &&
      b.ownerId === receiver &&
      !leaving.has(b.id) &&
      (takesGoods({ registry }, b, now) || (!!definitionOf(b)?.tradeOrders && b.activeFrom <= now)),
  );
  const capitals = kept.filter(isCapital);
  const targets = chosen.length > 0 ? chosen : capitals.length > 0 ? capitals : kept;

  const given = buildings.filter((b) => b.ownerId === giver);
  const own = given.filter(isCapital);
  const starts = from
    ? [from]
    : (own.length > 0 ? own : given.filter((b) => !!definitionOf(b)?.trading)).map(
        (b) => b.position,
      );
  let best: { from: MapPoint; to: BuildingState; distance: number } | null = null;
  for (const start of starts) {
    for (const to of targets) {
      const distance = distanceBetween(start, to.position);
      if (!best || distance < best.distance) best = { from: start, to, distance };
    }
  }
  return best && { from: best.from, to: best.to };
}
