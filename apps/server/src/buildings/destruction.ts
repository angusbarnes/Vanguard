import { and, eq } from 'drizzle-orm';
import { buildings, productionJobs, type Transaction } from '@vanguard/db';
import {
  instanceTransferEntries,
  spoilsOf,
  subtractUnits,
  transferEntries,
} from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { remember } from '../world/memory';
import { findPlayerAccountId, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction, retireUniqueAsset } from '../assets/ledger';
import { closeBankAccounts, raidBank } from '../bank/accounts';
import type { GameContext } from '../context';
import { loadTrophiesIn } from '../logistics/convoy-records';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { voidOffersFor } from '../trade/escrow';
import { buildingName } from './construction';
import { cancelRepair, changingWork } from './damage';
import { reassignBuilders } from './projects';
import { closeSurroundings } from './surroundings';
import { loadBuildingStates, productionAt, type BuildingRecord } from './records';

/**
 * Takes a building out of the game (spec 16.7). Its asset and contents leave
 * through the ledger, less the part that its destroyer takes; the row stays as
 * a record. Returns the goods that were taken. The building must be locked and
 * settled.
 */
export async function destroyBuilding(
  ctx: GameContext,
  tx: Transaction,
  fallen: BuildingRecord,
  by: {
    /** Game time, ms. */
    at: number;
    playerId: string;
    /** Units that have joined the army which did it. */
    captured: Readonly<Record<string, number>>;
    armyAccountId: string;
    /** Whether the destroyer is there to take anything. */
    loot: boolean;
    description: string;
  },
): Promise<AssetBalances> {
  // Listing something for trade protects nothing: it comes back first (spec 10.2).
  const name = `${buildingName(ctx, fallen)} at (${fallen.tileX}, ${fallen.tileY})`;
  await voidOffersFor(ctx, tx, fallen.id, `The ${name} was destroyed.`, by.at);
  const building = await cancelRepair(ctx, tx, fallen, by.at);
  const { worldId, inventoryAccountId, ownerPlayerId } = building;
  const state = (await loadBuildingStates(ctx, tx, worldId, [building])).get(building.id);
  const ownerAccountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
  const destroyerAccountId = await findPlayerAccountId(tx, worldId, by.playerId);
  if (!state || !ownerAccountId || !destroyerAccountId) {
    throw new Error(`Building ${building.id} cannot be settled`);
  }

  // What it had produced before the damage is part of the contents.
  const output = productionAt(ctx.definitions, building, state, by.at)?.made ?? {};
  const contents = { ...state.inventory };
  for (const [id, n] of Object.entries(output)) contents[id] = (contents[id] ?? 0) + n;
  const goods = by.loot ? spoilsOf(ctx.definitions, contents).goods : {};
  const lost = subtractUnits(subtractUnits(contents, goods), by.captured);

  // Trophies in a warehouse are nobody's loot: their owner gets them back. On display
  // in a museum, they are what the destroyer has come for (spec 8.12).
  const trophies = await loadTrophiesIn(tx, [inventoryAccountId]);

  const exhibited = !!ctx.definitions.buildings.get(building.buildingType)?.exhibits;
  const stolen = exhibited && by.loot && trophies.length > 0;
  const trophiesTo = stolen ? destroyerAccountId : ownerAccountId;

  if (by.loot) {
    await raidBank(ctx, tx, building, { playerId: by.playerId, health: 0, at: by.at });
  }
  await closeBankAccounts(ctx, tx, building, 'destroyed', by.at);

  await closeSurroundings(ctx, tx, building, by.at);
  const graveyard = await getSystemAccountId(tx, worldId, 'battle');
  await postTransaction(tx, {
    worldId,
    type: 'BUILDING_DESTROYED',
    actorPlayerId: by.playerId,
    reference: { type: 'building', id: building.id },
    description: by.description,
    gameTime: by.at,
    entries: [
      ...transferEntries(
        await getSystemAccountId(tx, worldId, 'production'),
        inventoryAccountId,
        output,
      ),
      ...transferEntries(inventoryAccountId, destroyerAccountId, goods),
      ...transferEntries(inventoryAccountId, by.armyAccountId, by.captured),
      ...transferEntries(inventoryAccountId, graveyard, lost),
      ...trophies.flatMap((t) =>
        instanceTransferEntries(inventoryAccountId, trophiesTo, t.assetDefinitionId, t.id),
      ),
      ...instanceTransferEntries(
        ownerAccountId,
        graveyard,
        building.buildingType,
        building.assetInstanceId,
      ),
    ],
  });
  await retireUniqueAsset(tx, building.assetInstanceId);

  await remember(
    tx,
    productionJobs,
    tx
      .update(productionJobs)
      .set({ status: 'lost' })
      .where(
        and(eq(productionJobs.buildingId, building.id), eq(productionJobs.status, 'in_progress')),
      )
      .returning(),
  );
  // A damaged building has stopped already, but it may fall at the first hit.
  await changingWork(ctx, tx, building, by.at, building.damagedAt === null, async () => {
    const at = new Date(by.at);
    await remember(
      tx,
      buildings,
      tx
        .update(buildings)
        .set({
          status: 'destroyed',
          health: 0,
          damagedAt: building.damagedAt ?? at,
          destroyedAt: at,
          destroyedByPlayerId: by.playerId,
          defensive: false,
        })
        .where(eq(buildings.id, building.id))
        .returning(),
    );
  });

  await reassignBuilders(ctx, tx, { worldId, playerId: ownerPlayerId }, by.at);

  await publishToWorld(tx, worldId, 'world.building.removed', { buildingId: building.id });
  await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', { buildingId: building.id });
  if (stolen) {
    const count = `${trophies.length} ${trophies.length === 1 ? 'trophy' : 'trophies'}`;
    await publishToPlayer(tx, by.playerId, 'player.notification', {
      message: `You have taken ${count} from the ${name}.`,
    });
    await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
      message: `The attacker has carried off ${count} from your ${name}.`,
    });
    for (const playerId of [by.playerId, ownerPlayerId]) {
      await publishToPlayer(tx, playerId, 'player.trophy.awarded', { instanceId: trophies[0]!.id });
    }
  }
  if (Object.keys(goods).length > 0) {
    const balances = await getBalances(tx, destroyerAccountId);
    await publishToPlayer(tx, by.playerId, 'player.assets.changed', { balances });
  }
  return goods;
}
