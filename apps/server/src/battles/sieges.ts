import { type Transaction } from '@vanguard/db';
import {
  assetName,
  standingAt,
  tileCentre,
  transferEntries,
  unitTotal,
  type MilitaryOccurrence,
} from '@vanguard/game-engine';
import { postTransaction } from '../assets/ledger';
import { insertArmyRow } from '../armies/units';
import { foreignArmyName, legColumns } from '../armies/records';
import { raidBank, raidedBy } from '../bank/accounts';
import { noRoomFor } from '../logistics/loot';
import { buildingName } from '../buildings/construction';
import { damageBuilding } from '../buildings/damage';
import { destroyBuilding } from '../buildings/destruction';
import { settleBuildings } from '../buildings/jobs';
import { loadBuildings, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { recordOf, type Military } from './military';

type BuildingOccurrence = Extract<MilitaryOccurrence, { buildingId: string }>;

/**
 * Writes the ledger, the buildings and the notifications for what armies do at
 * buildings (spec 16). Occurrences come in the order they happened, so each one
 * finds the building as the ones before have left it.
 */
export async function recordAtBuilding(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  event: BuildingOccurrence,
): Promise<void> {
  const { worldId } = military;
  const locked = await loadBuildings(tx, { id: event.buildingId });
  // Whatever was finished by then is inside. The simulation has counted on it.
  const [building] = await settleBuildings(ctx, tx, locked, event.at);
  if (!building) throw new Error(`Building ${event.buildingId} is not standing`);
  const place = `${buildingName(ctx, building)} ${coordinates(building)}`;
  const owner = building.ownerPlayerId;
  const notify = (playerId: string, message: string) =>
    publishToPlayer(tx, playerId, 'player.notification', { message });
  const changed = () =>
    publishToPlayer(tx, owner, 'player.building.changed', { buildingId: building.id });

  switch (event.type) {
    case 'army_stationed': {
      const army = recordOf(military, event.armyId);
      await postTransaction(tx, {
        worldId,
        type: 'ARMY_UNITS_MOVED',
        actorPlayerId: owner,
        reference: { type: 'army', id: army.id },
        description: `${army.name} went into ${place}`,
        gameTime: event.at,
        entries: transferEntries(army.inventoryAccountId, building.inventoryAccountId, event.units),
      });
      await changed();
      await notify(owner, `${army.name} is stationed in ${place}.`);
      return;
    }
    case 'guards_deployed': {
      const guards = recordOf(military, event.armyId);
      await postTransaction(tx, {
        worldId,
        type: 'ARMY_DEPLOYED',
        actorPlayerId: null,
        reference: { type: 'army', id: guards.id },
        description: `${guards.name} came out of ${place}`,
        gameTime: event.at,
        entries: transferEntries(
          building.inventoryAccountId,
          guards.inventoryAccountId,
          event.units,
        ),
      });
      const enemy = recordOf(military, event.enemyArmyId);
      await changed();
      await notify(owner, `${guards.name} came out of ${place} against ${foreignArmyName(enemy)}.`);
      return;
    }
    case 'siege_started': {
      const army = recordOf(military, event.armyId);
      await notify(owner, `${foreignArmyName(army)} is attacking your ${place}.`);
      await notify(
        army.ownerPlayerId,
        `${army.name} is attacking ${building.ownerName}'s ${place}.`,
      );
      return;
    }
    case 'order_unreachable': {
      const army = recordOf(military, event.armyId);
      await notify(
        army.ownerPlayerId,
        `There is no way over land to the ${place}. ${army.name} has stopped as close as it can get.`,
      );
      return;
    }
    case 'siege_abandoned': {
      const army = recordOf(military, event.armyId);
      await notify(army.ownerPlayerId, `${army.name} is too weak to damage the ${place}.`);
      return;
    }
    case 'building_damaged': {
      const army = military.state.armies.get(event.armyId);
      if (building.damagedAt === null && army?.bombard?.kind === 'building') {
        const shooter = recordOf(military, army.id);
        await notify(owner, `${foreignArmyName(shooter)} is shelling your ${place}.`);
      }
      // Guns at a distance take nothing.
      if (army?.bombard?.kind !== 'building') {
        const { ownerPlayerId: playerId } = recordOf(military, event.armyId);
        await raidBank(ctx, tx, building, { playerId, health: event.health, at: event.at });
      }
      await damageBuilding(ctx, tx, building, event.health, event.at);
      return;
    }
    case 'building_destroyed': {
      const army = recordOf(military, event.armyId);
      const { taken, leftOut } = await destroyBuilding(ctx, tx, building, {
        at: event.at,
        playerId: army.ownerPlayerId,
        captured: event.captured,
        armyAccountId: army.inventoryAccountId,
        // Guns at a distance take nothing.
        loot: !event.bombarded,
        description: `${army.ownerName} destroyed ${building.ownerName}'s ${place}`,
      });
      const money = await raidedBy(tx, building.id, army.ownerPlayerId);
      const loot = Object.entries({
        ...taken,
        ...event.captured,
        ...(money > 0 && { [ctx.definitions.config.money.currency]: money }),
      })
        .map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`)
        .join(', ');
      await notify(
        owner,
        `${army.ownerName} destroyed your ${place}.${money > 0 ? ` They carried off ${money.toLocaleString('en')} coins.` : ''}`,
      );
      await notify(
        army.ownerPlayerId,
        `${army.name} destroyed ${building.ownerName}'s ${place}.${loot && ` Taken: ${loot}.`}${noRoomFor(ctx, leftOut)}`,
      );
    }
  }
}

/**
 * Adds the army that the units of a building have become. They follow through
 * the ledger when the occurrence is recorded.
 */
export async function insertGuards(
  tx: Transaction,
  military: Military,
  event: Extract<MilitaryOccurrence, { type: 'guards_deployed' }>,
): Promise<void> {
  const [building] = await loadBuildings(tx, { id: event.buildingId });
  if (!building) throw new Error(`Building ${event.buildingId} is not standing`);
  await insertArmyRow(tx, military, unitTotal(event.units), {
    id: event.armyId,
    ownerPlayerId: building.ownerPlayerId,
    engageableFrom: new Date(event.at),
    ...legColumns(standingAt(tileCentre({ x: building.tileX, y: building.tileY }), event.at)),
  });
}

const coordinates = (b: BuildingRecord) => `(${b.tileX}, ${b.tileY})`;
