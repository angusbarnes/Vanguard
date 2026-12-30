import { and, count, eq, inArray, max } from 'drizzle-orm';
import { armies, assetAccounts, buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  assetName,
  distanceBetween,
  isMoving,
  standingAt,
  tileCentre,
  transferEntries,
  type MapPoint,
} from '@vanguard/game-engine';
import type {
  Army,
  AssetAmounts,
  CreateArmyRequest,
  TransferArmyUnitsRequest,
  UnitHolder,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { createArmyAccount, ensurePlayerAccount } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { buildingName } from '../buildings/construction';
import { settleBuildings } from '../buildings/jobs';
import { loadBuildings, statusAt, type BuildingRecord } from '../buildings/records';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { publishToPlayer, publishToWorld } from '../realtime/publish';
import {
  armyName,
  armyPosition,
  legColumns,
  legOf,
  loadArmies,
  toArmy,
  withUnits,
  type ArmyRecord,
} from './records';

/**
 * Forming and changing armies (spec 12.3). Deploying, splitting, reinforcing,
 * merging and stationing are one operation: units go from one holder to
 * another, at least one of which is an army. Doing them all here means there
 * is one set of rules, and one place that could ever lose a soldier.
 */

/** One side of a movement of units, locked and checked. */
interface Holder {
  accountId: string;
  position: MapPoint;
  label: string;
  army?: ArmyRecord;
  building?: BuildingRecord;
}

/** Deploys units from a garrison, or splits them off an army standing in the field. */
export async function createArmy(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { from, units }: CreateArmyRequest,
): Promise<Army> {
  requireUnits(ctx, units);
  const playerAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return ctx.db.transaction(async (tx) => {
    // A player's new armies are created one at a time, so that the limit and
    // the numbering hold.
    await tx
      .select({ id: assetAccounts.id })
      .from(assetAccounts)
      .where(eq(assetAccounts.id, playerAccountId))
      .for('no key update');
    const { holders, now } = await lockHolders(ctx, tx, world, playerId, [from]);
    const [source] = holders;
    if (!source) throw new Error('Source of the units was not loaded');

    const { maxPerPlayer } = ctx.definitions.config.army;
    const mine = and(eq(armies.worldId, world.id), eq(armies.ownerPlayerId, playerId));
    const [active] = await tx
      .select({ n: count() })
      .from(armies)
      .where(and(mine, eq(armies.status, 'active')));
    if ((active?.n ?? 0) >= maxPerPlayer) {
      throw new AppError(
        409,
        'ARMY_LIMIT_REACHED',
        `You can have at most ${maxPerPlayer} armies at once.`,
      );
    }
    const [last] = await tx
      .select({ number: max(armies.number) })
      .from(armies)
      .where(mine);

    const accountId = await createArmyAccount(tx, world.id);
    const [created] = await tx
      .insert(armies)
      .values({
        worldId: world.id,
        ownerPlayerId: playerId,
        number: (last?.number ?? 0) + 1,
        inventoryAccountId: accountId,
        ...legColumns(standingAt(source.position, now)),
      })
      .returning();
    if (!created) throw new Error('Army insert returned no row');
    const [army] = await loadArmies(tx, eq(armies.id, created.id));
    if (!army) throw new Error('New army could not be read back');

    const target: Holder = {
      accountId,
      position: source.position,
      label: armyName(army),
      army,
    };
    await postMovement(ctx, tx, world, playerId, 'ARMY_DEPLOYED', source, target, units, now);
    const [left] = source.army ? await withUnits(tx, [source.army]) : [];
    if (left && Object.keys(left.units).length === 0) {
      throw new AppError(409, 'ARMY_WOULD_BE_EMPTY', 'Leave at least one unit behind.');
    }
    await announce(tx, world, playerId, [source, target]);
    return ownView(tx, army);
  });
}

/** Moves units between an army and another army or a garrison beside it. */
export async function transferArmyUnits(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  { from, to, units }: TransferArmyUnitsRequest,
): Promise<void> {
  requireUnits(ctx, units);
  await ctx.db.transaction(async (tx) => {
    const { holders, now } = await lockHolders(ctx, tx, world, playerId, [from, to]);
    const [source, target] = holders;
    if (!source || !target) throw new Error('Both sides of the transfer must be loaded');
    const range = ctx.definitions.config.army.interactionRange;
    if (distanceBetween(source.position, target.position) > range) {
      throw new AppError(
        409,
        'OUT_OF_RANGE',
        `They must be within ${range} ${range === 1 ? 'tile' : 'tiles'} of each other.`,
      );
    }
    await postMovement(ctx, tx, world, playerId, 'ARMY_UNITS_MOVED', source, target, units, now);
    await announce(tx, world, playerId, [source, target]);
  });
}

function requireUnits(ctx: GameContext, units: AssetAmounts): void {
  for (const id of Object.keys(units)) {
    if (!ctx.definitions.units.has(id)) {
      throw new AppError(400, 'UNKNOWN_UNIT', `"${id}" is not a unit.`);
    }
  }
}

/** Locks the holders, buildings before armies, and checks that units can change hands there. */
async function lockHolders(
  ctx: GameContext,
  tx: Transaction,
  world: WorldRow,
  playerId: string,
  refs: readonly UnitHolder[],
): Promise<{ holders: Holder[]; now: number }> {
  const ids = (type: UnitHolder['type']) => refs.filter((r) => r.type === type).map((r) => r.id);
  const lockedBuildings =
    ids('building').length === 0
      ? []
      : await loadBuildings(
          tx,
          and(
            eq(buildings.worldId, world.id),
            eq(buildings.ownerPlayerId, playerId),
            inArray(buildings.id, ids('building')),
          ),
          { lock: true },
        );
  const lockedArmies =
    ids('army').length === 0
      ? []
      : await loadArmies(
          tx,
          and(
            eq(armies.worldId, world.id),
            eq(armies.ownerPlayerId, playerId),
            inArray(armies.id, ids('army')),
          ),
          { lock: true },
        );
  const now = await getGameTime(ctx, tx, world.id);

  const holders = refs.map((ref): Holder => {
    if (ref.type === 'army') {
      const army = lockedArmies.find((a) => a.id === ref.id);
      if (!army) throw armyNotFound();
      if (isMoving(legOf(army), now)) {
        throw new AppError(409, 'ARMY_MOVING', `${armyName(army)} must stand still first.`);
      }
      return {
        accountId: army.inventoryAccountId,
        position: armyPosition(army, now),
        label: armyName(army),
        army,
      };
    }
    const building = lockedBuildings.find((b) => b.id === ref.id);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    if (statusAt(building, now) !== 'active') {
      throw new AppError(409, 'BUILDING_NOT_READY', 'This building is still under construction.');
    }
    if (!ctx.definitions.buildings.get(building.buildingType)?.garrison) {
      throw new AppError(409, 'NOT_A_GARRISON', 'Armies form and rest at a barracks or outpost.');
    }
    return {
      accountId: building.inventoryAccountId,
      position: tileCentre({ x: building.tileX, y: building.tileY }),
      label: `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`,
      building,
    };
  });
  // Soldiers whose training is due can be deployed at once.
  await settleBuildings(ctx, tx, lockedBuildings, now);
  return { holders, now };
}

export const armyNotFound = () => new AppError(404, 'ARMY_NOT_FOUND', 'You have no such army.');

async function postMovement(
  ctx: GameContext,
  tx: Transaction,
  world: WorldRow,
  playerId: string,
  type: 'ARMY_DEPLOYED' | 'ARMY_UNITS_MOVED',
  from: Holder,
  to: Holder,
  units: AssetAmounts,
  now: number,
): Promise<void> {
  const moved = Object.entries(units)
    .map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`)
    .join(', ');
  const army = to.army ?? from.army;
  await postTransaction(tx, {
    worldId: world.id,
    type,
    actorPlayerId: playerId,
    ...(army && { reference: { type: 'army', id: army.id } }),
    description: `Moved ${moved} from ${from.label} to ${to.label}`,
    gameTime: now,
    entries: transferEntries(from.accountId, to.accountId, units),
  });
}

/** Tells everyone about the armies after units moved, and disbands those left empty. */
async function announce(
  tx: Transaction,
  world: WorldRow,
  playerId: string,
  holders: readonly Holder[],
): Promise<void> {
  for (const { building } of holders) {
    if (!building) continue;
    await publishToPlayer(tx, playerId, 'player.building.changed', { buildingId: building.id });
  }
  const involved = holders.flatMap((h) => (h.army ? [h.army] : []));
  for (const { army, units } of await withUnits(tx, involved)) {
    if (Object.keys(units).length === 0) {
      await tx.update(armies).set({ status: 'disbanded' }).where(eq(armies.id, army.id));
      await publishToWorld(tx, world.id, 'world.army.removed', { armyId: army.id });
    } else {
      await publishToWorld(tx, world.id, 'world.army.changed', toArmy(army, units, false));
    }
  }
}

async function ownView(tx: Transaction, army: ArmyRecord): Promise<Army> {
  const [found] = await withUnits(tx, [army]);
  return toArmy(army, found?.units ?? {}, true);
}
