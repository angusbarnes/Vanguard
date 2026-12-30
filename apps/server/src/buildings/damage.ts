import { and, eq } from 'drizzle-orm';
import { buildings, productionJobs, type Transaction, type WorldRow } from '@vanguard/db';
import {
  distanceBetween,
  positionAt,
  repairCost,
  tileCentre,
  transferEntries,
} from '@vanguard/game-engine';
import type { BuildingCommandResponse } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { ensurePlayerAccount, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { runInWorld, type Military } from '../battles/military';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import { interruptResearch } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import { buildingName } from './construction';
import { settleBuildings } from './jobs';
import {
  loadBuildings,
  loadBuildingStates,
  loadCurrentJobs,
  loadOwnedBuildings,
  productionAt,
  toPublicBuilding,
  workedAt,
  type BuildingRecord,
} from './records';

/**
 * Damage and repair (spec 16.5). A damaged building stops at the moment of the
 * first hit, which `damaged_at` records. Production and jobs look at it when
 * they are calculated, so only research, which adds up several buildings, has
 * to be told.
 */

/** Records what is left of a building after a hit. The building must be locked. */
export async function damageBuilding(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  health: number,
  /** Game time, ms. */
  at: number,
): Promise<void> {
  const damagedAt = building.damagedAt ?? new Date(at);
  await changingWork(ctx, tx, building, at, building.damagedAt === null, async () => {
    await tx.update(buildings).set({ health, damagedAt }).where(eq(buildings.id, building.id));
  });
  await publishToWorld(
    tx,
    building.worldId,
    'world.building.changed',
    toPublicBuilding({ ...building, health, damagedAt }, at),
  );
}

/** Makes a change that stops or restarts a building. For a university, research has to know. */
export async function changingWork(
  ctx: GameContext,
  tx: Transaction,
  building: BuildingRecord,
  at: number,
  /** Whether it was working before, or will be afterwards. */
  affected: boolean,
  change: () => Promise<void>,
): Promise<void> {
  if (!affected || !ctx.definitions.buildings.get(building.buildingType)?.research) {
    return change();
  }
  const owner = { worldId: building.worldId, playerId: building.ownerPlayerId };
  await interruptResearch(ctx, tx, owner, at, change);
}

/** Pays for a building to be made whole. It continues where it stopped. */
export async function repairBuilding(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  buildingId: string,
): Promise<BuildingCommandResponse> {
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now, military) => {
    const locked = await loadBuildings(
      tx,
      and(eq(buildings.id, buildingId), eq(buildings.ownerPlayerId, playerId)),
      { lock: true },
    );
    if (!locked[0]) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (!locked[0].damagedAt) {
      throw new AppError(409, 'NOT_DAMAGED', 'This building is not damaged.');
    }
    if (isUnderSiege(ctx, military, locked[0])) {
      throw new AppError(409, 'UNDER_SIEGE', 'Drive the attackers away first.');
    }
    const [building] = await settleBuildings(ctx, tx, locked, now);
    const definition = ctx.definitions.buildings.get(locked[0].buildingType);
    if (!building?.damagedAt || !definition) throw new Error('Building could not be settled');
    // Until then it had worked, and from now on it continues.
    const stoppedAt = workedAt(ctx.definitions, building, now);

    // What it had produced is written down, because its production restarts now.
    const state = (await loadBuildingStates(ctx, tx, world.id, [building])).get(building.id);
    const production = state && productionAt(ctx.definitions, building, state, now);
    const entries = [
      ...transferEntries(
        playerAccountId,
        await getSystemAccountId(tx, world.id, 'construction'),
        repairCost(ctx.definitions, definition, building.health),
      ),
      ...(production
        ? transferEntries(
            await getSystemAccountId(tx, world.id, 'production'),
            building.inventoryAccountId,
            { [production.profile.assetId]: production.produced },
          )
        : []),
    ];
    const name = buildingName(ctx, building);
    if (entries.length > 0) {
      await postTransaction(tx, {
        worldId: world.id,
        type: 'REPAIR',
        actorPlayerId: playerId,
        reference: { type: 'building', id: building.id },
        description: `Repaired ${name} at (${building.tileX}, ${building.tileY})`,
        gameTime: now,
        entries,
      });
    }

    const change = {
      health: definition.health,
      damagedAt: null,
      // Time spent on an unfinished unit still counts.
      ...(production && {
        lastProductionAt: new Date(
          Math.max(
            production.lastProductionAt, // Damaged before it was finished.
            now - Math.max(0, stoppedAt - production.lastProductionAt),
          ),
        ),
      }),
    };
    await changingWork(ctx, tx, building, now, true, async () => {
      await tx.update(buildings).set(change).where(eq(buildings.id, building.id));
    });
    if (now > stoppedAt) await resumeJob(tx, building, now - stoppedAt);

    const balances = await getBalances(tx, playerAccountId);
    await publishToWorld(
      tx,
      world.id,
      'world.building.changed',
      toPublicBuilding({ ...building, ...change }, now),
    );
    await publishToPlayer(tx, playerId, 'player.assets.changed', { balances });
    return {
      buildings: await loadOwnedBuildings(ctx, tx, world.id, eq(buildings.id, buildingId), now),
      balances,
    };
  });
}

/** Moves a paused job by the time it stood still. */
async function resumeJob(tx: Transaction, building: BuildingRecord, pause: number): Promise<void> {
  const job = (await loadCurrentJobs(tx, [building.id])).get(building.id);
  if (!job) return;
  const completesAt = job.completesAt.getTime() + pause;
  await tx
    .update(productionJobs)
    .set({
      startedAt: new Date(job.startedAt.getTime() + pause),
      completesAt: new Date(completesAt),
    })
    .where(eq(productionJobs.id, job.id));
  await scheduleEvent(tx, {
    worldId: building.worldId,
    type: 'MANUFACTURING_COMPLETE',
    entityType: 'production_job',
    entityId: job.id,
    dueGameTime: completesAt,
  });
}

/** Whether an army that is ordered to attack the building is there, fighting or not. */
function isUnderSiege(ctx: GameContext, { state, now }: Military, b: BuildingRecord): boolean {
  const position = tileCentre({ x: b.tileX, y: b.tileY });
  const { engagementRadius } = ctx.definitions.config.battle;
  return [...state.armies.values()].some(
    (a) =>
      a.target?.order === 'attack' &&
      a.target.buildingId === b.id &&
      distanceBetween(positionAt(a.leg, now), position) <= engagementRadius,
  );
}
