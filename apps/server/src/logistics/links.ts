import { buildings, type Transaction, type WorldRow } from '@vanguard/db';
import { canLink, linkRefusal, type LinkRefusal, type StoreLink } from '@vanguard/game-engine';
import type { OwnedBuilding, SetLinksRequest } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { buildingName } from '../buildings/construction';
import {
  loadBuildings,
  loadOwnedBuildings,
  statusAt,
  type BuildingRecord,
} from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { runInWorld } from '../world/commands';
import { changeRow } from '../world/memory';
import { endSchedulesOf } from './schedules';

/** The stores that buildings deliver to and draw from (spec 8.14). */

const REFUSALS: Record<LinkRefusal, string> = {
  NOT_A_WAREHOUSE: 'Choose a storage building.',
  LOOT_ONLY: 'That is only for what you have taken from others.',
  TO_BE_DESTROYED: 'What is in there is to be destroyed.',
  STORE_TOO_FAR: 'That store is too far away.',
};

export async function setLinks(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
  { deliverToId, drawFromId }: SetLinksRequest,
): Promise<OwnedBuilding> {
  return runInWorld(ctx, world.id, async (tx, now) => {
    const { definitions } = ctx;
    const find = async (id: string) =>
      (await loadBuildings(tx, { id, ownerPlayerId: playerId })).at(0);
    const building = await find(buildingId);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');

    const check = async (storeId: string | null | undefined, link: StoreLink) => {
      if (!storeId) return;
      if (!canLink(definitions, building.buildingType, link)) {
        const name = buildingName(ctx, building).toLowerCase();
        throw new AppError(
          409,
          'NOTHING_TO_LINK',
          `A ${name} has nothing to ${link === 'deliver' ? 'deliver' : 'draw from a store'}.`,
        );
      }
      const store = await find(storeId);
      if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'You have no such store.');
      if (statusAt(store, now) !== 'active') {
        throw new AppError(409, 'BUILDING_NOT_READY', 'That store is still under construction.');
      }
      const refusal = linkRefusal(definitions, building, store, link);
      if (refusal) throw new AppError(409, refusal, REFUSALS[refusal]);
    };
    await check(deliverToId, 'deliver');
    await check(drawFromId, 'draw');
    // One that is left out stays as it is.
    changeRow(tx, buildings, buildingId, { deliverToId, drawFromId });
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId });
    const [changed] = await loadOwnedBuildings(ctx, tx, world.id, { id: buildingId }, now);
    if (!changed) throw new Error('Building could not be read back');
    return changed;
  });
}

/**
 * Ends everything that uses a store which its owner does not have any more. The
 * buildings linked to it go back to what warehouses and capitals do by themselves.
 */
export async function forgetStore(
  ctx: GameContext,
  tx: Transaction,
  /** As it was before. */
  store: BuildingRecord,
  /** What has happened to it. */
  why: string,
): Promise<void> {
  const { id, worldId, ownerPlayerId } = store;
  const owned = await loadBuildings(tx, { worldId, ownerPlayerId });
  const linked = owned.filter((b) => b.deliverToId === id || b.drawFromId === id);
  for (const b of linked) {
    changeRow(tx, buildings, b.id, {
      ...(b.deliverToId === id && { deliverToId: null }),
      ...(b.drawFromId === id && { drawFromId: null }),
    });
    await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', { buildingId: b.id });
  }
  const ended = await endSchedulesOf(tx, store);
  const effects = [
    linked.length > 0 &&
      (linked.length === 1 ? '1 building used it' : `${linked.length} buildings used it`),
    ended > 0 &&
      (ended === 1 ? '1 convoy schedule has ended' : `${ended} convoy schedules have ended`),
  ].filter((e) => e !== false);
  if (effects.length === 0) return;
  const name = store.name ?? buildingName(ctx, store);
  await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
    message: `Your ${name} at (${store.tileX}, ${store.tileY}) ${why}: ${effects.join(', and ')}.`,
  });
}
