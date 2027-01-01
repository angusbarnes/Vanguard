import type { Cargo, MoveStockRequest, OwnedBuilding, SendConvoyRequest } from '@vanguard/shared';
import { capitalsOf, convoyTime, isServedBy, warehousesOf } from './stores';

/** How goods get from one store to another (spec 8.9, 8.10). A store without id is the main inventory. */
export type Route =
  /** Carried by hand, at once: a capital reaches the warehouse. */
  | { by: 'hand'; warehouseId: string; direction: 'in' | 'out'; duration: 0 }
  | { by: 'convoy'; fromBuildingId: string; toBuildingId: string; duration: number };

type Situation = Parameters<typeof convoyTime>[0];

/** The quickest way between two stores of the player, or null if there is none. */
export function routeBetween(
  game: Situation,
  fromId: string,
  toId: string,
  now: number,
): Route | null {
  if (fromId === toId) return null;
  const warehouses = warehousesOf(game.ownBuildings);
  const capitals = capitalsOf(game.ownBuildings);
  const convoy = (from: OwnedBuilding, to: OwnedBuilding): Route => ({
    by: 'convoy',
    fromBuildingId: from.id,
    toBuildingId: to.id,
    duration: convoyTime(game, from, to, now),
  });
  const from = warehouses.find((w) => w.id === fromId);
  const to = warehouses.find((w) => w.id === toId);
  if (from && to) return convoy(from, to);

  // One of them is the main inventory, which every capital gives access to.
  const warehouse = from ?? to;
  if (!warehouse || (fromId !== '' && toId !== '')) return null;
  const direction = to ? 'in' : 'out';
  if (capitals.some((c) => isServedBy(c, warehouse))) {
    return { by: 'hand', warehouseId: warehouse.id, direction, duration: 0 };
  }
  return (
    capitals
      .map((c) => (to ? convoy(c, warehouse) : convoy(warehouse, c)))
      .sort((a, b) => a.duration - b.duration)[0] ?? null
  );
}

export function shipAlong(
  game: {
    moveStock: (warehouseId: string, request: MoveStockRequest) => Promise<void>;
    sendConvoy: (request: SendConvoyRequest) => Promise<void>;
  },
  route: Route,
  cargo: Cargo,
  /** An army that goes along with a convoy. */
  escortArmyId?: string,
): Promise<void> {
  return route.by === 'hand'
    ? game.moveStock(route.warehouseId, { direction: route.direction, ...cargo })
    : game.sendConvoy({
        fromBuildingId: route.fromBuildingId,
        toBuildingId: route.toBuildingId,
        ...cargo,
        ...(escortArmyId && { escortArmyId }),
      });
}
