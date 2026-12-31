import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import { transferEntries, unitTotal, type MilitaryOccurrence } from '@vanguard/game-engine';
import { foreignArmyName } from '../armies/records';
import { getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { buildingName } from '../buildings/construction';
import { loadBuildings } from '../buildings/records';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { recordOf, type Military } from './military';

type FireOccurrence = Extract<
  MilitaryOccurrence,
  { type: 'building_fired' | 'army_shelled' | 'bombardment_ended' }
>;

/**
 * Writes the losses and notifications of fire from a distance: the guns of
 * buildings (spec 16.8) and bombardments (spec 14.10).
 */
export async function recordFire(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  event: FireOccurrence,
): Promise<void> {
  const { worldId, state } = military;
  const army = recordOf(military, event.armyId);
  const notify = (playerId: string, message: string) =>
    publishToPlayer(tx, playerId, 'player.notification', { message });

  if (event.type === 'bombardment_ended') {
    await notify(
      army.ownerPlayerId,
      `${army.name} has stopped bombarding: nothing is left within reach.`,
    );
    return;
  }
  const lost = unitTotal(event.losses);
  if (lost === 0) return;

  let source: string;
  let shooterId: string;
  if (event.type === 'army_shelled') {
    const shooter = recordOf(military, event.byArmyId);
    shooterId = shooter.ownerPlayerId;
    source = foreignArmyName(shooter);
  } else {
    const [building] = await loadBuildings(tx, eq(buildings.id, event.buildingId));
    if (!building) throw new Error(`Building ${event.buildingId} does not exist`);
    shooterId = building.ownerPlayerId;
    source = `${building.ownerName}'s ${buildingName(ctx, building)}`;
  }
  await postTransaction(tx, {
    worldId,
    type: 'BATTLE_LOSSES',
    actorPlayerId: null,
    reference: { type: 'army', id: army.id },
    description: `${army.name} lost ${lost} to fire from ${source}`,
    gameTime: event.at,
    entries: transferEntries(
      army.inventoryAccountId,
      await getSystemAccountId(tx, worldId, 'battle'),
      event.losses,
    ),
  });
  const destroyed = !state.armies.has(army.id);
  await notify(
    army.ownerPlayerId,
    `${army.name} lost ${lost} to fire from ${source}${destroyed ? ', and is no more' : ''}.`,
  );
  if (destroyed) await notify(shooterId, `${foreignArmyName(army)} was destroyed by your guns.`);
}
