import {
  canLink,
  deliveryStores,
  distanceBetween,
  linkRefusal,
  warehousesAround,
  type StoreLink,
} from '@vanguard/game-engine';
import type { ConvoySchedule, OwnedBuilding } from '@vanguard/shared';
import type { MapLink } from './bridge';
import { buildingDefinition, definitions } from './definitions';
import { warehousesOf } from './stores';

/** The stores that a building can be told to deliver to or to draw from, the nearest first (spec 8.14). */
export function linkableStores(
  own: readonly OwnedBuilding[],
  building: OwnedBuilding,
  link: StoreLink,
): OwnedBuilding[] {
  if (!canLink(definitions, building.buildingType, link)) return [];
  return warehousesOf(own)
    .filter((s) => linkRefusal(definitions, siteOf(building), siteOf(s), link) === null)
    .sort((a, b) => distanceBetween(a, building) - distanceBetween(b, building));
}

/** Whether the goods that a building makes stay in it until the player collects them (spec 8.3). */
export function waitsForPlayer(own: readonly OwnedBuilding[], building: OwnedBuilding): boolean {
  if (!canLink(definitions, building.buildingType, 'deliver')) return false;
  const stores = warehousesOf(own)
    .filter((w) => w.damagedAt === null)
    .map((w) => ({ ...siteOf(w), autoCollect: w.autoCollect }));
  const { deliverToId } = building;
  return deliveryStores(definitions, { ...siteOf(building), deliverToId }, stores).length === 0;
}

/**
 * Which way goods go between the player's buildings: to and from the stores
 * that the player chose, by schedules, and, where nothing was chosen, to and
 * from the warehouses that collect and supply by themselves.
 */
export function supplyLines(
  own: readonly OwnedBuilding[],
  schedules: readonly Pick<ConvoySchedule, 'fromBuildingId' | 'toBuildingId'>[],
): MapLink[] {
  const byId = new Map(own.map((b) => [b.id, b]));
  const lines: MapLink[] = [];
  const add = (
    kind: MapLink['kind'],
    from: OwnedBuilding | undefined,
    to: OwnedBuilding | undefined,
    automatic = false,
  ) => {
    if (!from || !to) return;
    lines.push({ kind, from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y }, automatic });
  };
  const working = warehousesOf(own).filter((w) => w.damagedAt === null);
  const collectors = working.filter((w) => w.autoCollect).map(siteOf);
  const suppliers = working.filter((w) => w.autoSupply).map(siteOf);
  for (const b of own) {
    if (b.status !== 'active') continue;
    if (b.deliverToId !== null) add('deliver', b, byId.get(b.deliverToId));
    else if (canLink(definitions, b.buildingType, 'deliver')) {
      // The nearest comes first; the others only get what does not fit there.
      const [nearest] = warehousesAround(definitions, 'collects', collectors, siteOf(b));
      if (nearest) add('deliver', b, byId.get(nearest.id), true);
    }
    if (b.drawFromId !== null) add('draw', byId.get(b.drawFromId), b);
    else if (canLink(definitions, b.buildingType, 'draw')) {
      for (const w of warehousesAround(definitions, 'supplies', suppliers, siteOf(b))) {
        add('draw', byId.get(w.id), b, true);
      }
    }
  }
  for (const s of schedules) add('schedule', byId.get(s.fromBuildingId), byId.get(s.toBuildingId));
  return lines;
}

/**
 * What a building makes at the moment, if that could be something else: by a
 * recipe, or as the crop or the deposit that was chosen. Null if it makes
 * nothing, or always the same.
 */
export function productOf(b: OwnedBuilding): string | null {
  if (b.status !== 'active') return null;
  const recipe = definitions.recipes.get(b.job?.recipeId ?? b.continuousRecipeId ?? '');
  if (recipe) return Object.keys(recipe.outputs)[0] ?? null;
  const rates = buildingDefinition(b.buildingType)?.production?.baseRatePerHour ?? {};
  return b.production && Object.keys(rates).length > 1 ? b.production.assetId : null;
}

const siteOf = (b: OwnedBuilding) => ({
  id: b.id,
  buildingType: b.buildingType,
  tileX: b.x,
  tileY: b.y,
});
