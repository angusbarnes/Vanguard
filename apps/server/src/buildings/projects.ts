import { and, eq, gt, ne, or } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import {
  builderCount,
  nextProjectStart,
  rescheduleProjects,
  type Project,
} from '@vanguard/game-engine';
import type { GameContext } from '../context';
import { publishToWorld } from '../realtime/publish';
import { scheduleCompletion } from '../research/service';
import { scheduleEvent } from '../scheduler/events';
import { loadBuildings, toPublicBuilding, type BuildingRecord } from './records';

/**
 * The building projects of a player (spec 7.4). Their times are kept with the
 * buildings. A project that waits for a builder has a start in the future, and
 * nothing has to happen when its turn comes.
 */

type BuildingProject = Project & { building: BuildingRecord; kind: 'construction' | 'repair' };

const EVENT = {
  construction: 'BUILDING_CONSTRUCTION_COMPLETE',
  repair: 'BUILDING_REPAIR_COMPLETE',
} as const;

/** Projects at work or waiting at a moment in game time (ms). */
async function loadProjects(
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  at: number,
): Promise<BuildingProject[]> {
  const time = new Date(at);
  const records = await loadBuildings(
    tx,
    and(
      eq(buildings.worldId, owner.worldId),
      eq(buildings.ownerPlayerId, owner.playerId),
      or(
        and(ne(buildings.status, 'active'), gt(buildings.constructionCompletesAt, time)),
        gt(buildings.repairCompletesAt, time),
      ),
    ),
  );
  return records.flatMap((building) => {
    const { constructionStartedAt, constructionCompletesAt, repairStartedAt, repairCompletesAt } =
      building;
    const projects: BuildingProject[] = [];
    if (building.status === 'under_construction' && constructionCompletesAt > time) {
      projects.push({
        building,
        kind: 'construction',
        startsAt: constructionStartedAt.getTime(),
        completesAt: constructionCompletesAt.getTime(),
      });
    }
    if (repairStartedAt && repairCompletesAt && repairCompletesAt > time) {
      projects.push({
        building,
        kind: 'repair',
        startsAt: repairStartedAt.getTime(),
        completesAt: repairCompletesAt.getTime(),
      });
    }
    return projects;
  });
}

/** How many builders a player has at a moment in game time (ms). */
async function countBuilders(
  ctx: GameContext,
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  at: number,
): Promise<number> {
  const standing = await loadBuildings(
    tx,
    and(eq(buildings.worldId, owner.worldId), eq(buildings.ownerPlayerId, owner.playerId)),
  );
  return builderCount(
    ctx.definitions,
    standing.map((b) => ({
      type: b.buildingType,
      activeFrom: b.constructionCompletesAt.getTime(),
      damagedAt: b.damagedAt?.getTime() ?? null,
      population: b.population,
    })),
    at,
  );
}

/** Whether buildings of this type change the number of builders when they start or stop working. */
export const housesBuilders = (ctx: GameContext, b: { buildingType: string }): boolean =>
  (ctx.definitions.buildings.get(b.buildingType)?.housesBuilders ?? 0) > 0;

/** The times of a new project, which takes its place behind all others of the player. */
export async function planProject(
  ctx: GameContext,
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  now: number,
  durationMs: number,
): Promise<Project> {
  const ends = (await loadProjects(tx, owner, now)).map((p) => p.completesAt);
  const startsAt = nextProjectStart(ends, now, await countBuilders(ctx, tx, owner, now));
  return { startsAt, completesAt: startsAt + durationMs };
}

export const scheduleProjectEnd = (
  tx: Transaction,
  worldId: string,
  buildingId: string,
  kind: keyof typeof EVENT,
  completesAt: number,
) =>
  scheduleEvent(tx, {
    worldId,
    type: EVENT[kind],
    entityType: 'building',
    entityId: buildingId,
    due: { gameTime: completesAt },
  });

/** Replans the waiting projects after one ended before its time, or the number of builders changed. */
export async function reassignBuilders(
  ctx: GameContext,
  tx: Transaction,
  owner: { worldId: string; playerId: string },
  at: number,
): Promise<void> {
  const moved = rescheduleProjects(
    await loadProjects(tx, owner, at),
    at,
    await countBuilders(ctx, tx, owner, at),
  );
  for (const { building, kind, startsAt, completesAt } of moved) {
    const start = new Date(startsAt);
    const end = new Date(completesAt);
    await tx
      .update(buildings)
      .set(
        kind === 'construction'
          ? { constructionStartedAt: start, constructionCompletesAt: end }
          : { repairStartedAt: start, repairCompletesAt: end },
      )
      .where(eq(buildings.id, building.id));
    await scheduleProjectEnd(tx, owner.worldId, building.id, kind, completesAt);
    const [changed] = await loadBuildings(tx, eq(buildings.id, building.id));
    if (changed) {
      const view = toPublicBuilding(changed, at);
      await publishToWorld(tx, owner.worldId, 'world.building.changed', view);
    }
  }
  // The current research project counts on universities that are not finished yet.
  if (moved.some((p) => ctx.definitions.buildings.get(p.building.buildingType)?.research)) {
    await scheduleCompletion(ctx, tx, owner.worldId, owner.playerId);
  }
}
