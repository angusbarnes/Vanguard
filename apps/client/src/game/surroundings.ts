import { Land } from './map/land';
import type { AreaUpdate, Army, Convoy, PublicBuilding, SettlementBlock } from '@vanguard/shared';

/**
 * What the server has told about other players (spec 21.1): what is in the area
 * on screen, what comes near the player's own buildings, and, from far away,
 * how many buildings there are where. All by id.
 */
export interface Surroundings {
  buildings: ReadonlyMap<string, PublicBuilding>;
  armies: ReadonlyMap<string, Army>;
  convoys: ReadonlyMap<string, Convoy>;
  /** By place. Kept while looking from nearby, so that there is something to show on the way back. */
  settlements: ReadonlyMap<string, SettlementBlock>;
  /** Of the whole world, wherever the player looks. */
  land: Land;
}

export const NOTHING_AROUND: Surroundings = {
  buildings: new Map(),
  armies: new Map(),
  convoys: new Map(),
  settlements: new Map(),
  land: Land.NONE,
};

/** What nobody has changed stays the same object, so that it is not drawn again. */
function change<T extends { id: string }>(
  known: ReadonlyMap<string, T>,
  put: readonly T[],
  gone: readonly string[],
): ReadonlyMap<string, T> {
  const leaving = gone.filter((id) => known.has(id));
  if (put.length === 0 && leaving.length === 0) return known;
  const next = new Map(known);
  for (const id of leaving) next.delete(id);
  for (const thing of put) next.set(thing.id, thing);
  return next;
}

function changeSettlements(
  known: Surroundings['settlements'],
  update: AreaUpdate['settlements'],
): Surroundings['settlements'] {
  if (!update) return known;
  const next = new Map(update.all ? [] : known);
  for (const block of update.blocks) {
    const key = `${block.x},${block.y}`;
    if (block.parts.length > 0) next.set(key, block);
    else next.delete(key);
  }
  return next;
}

export function applyUpdate(before: Surroundings, update: AreaUpdate): Surroundings {
  const known = update.fresh
    ? { ...NOTHING_AROUND, settlements: before.settlements, land: before.land }
    : before;
  return {
    buildings: change(known.buildings, update.buildings, update.gone),
    armies: change(known.armies, update.armies, update.gone),
    convoys: change(known.convoys, update.convoys, update.gone),
    settlements: changeSettlements(known.settlements, update.settlements),
    land: update.territory ? known.land.with(update.territory) : known.land,
  };
}
