import { and, eq, inArray } from 'drizzle-orm';
import { armies, buildings, type Transaction, type WorldRow } from '@vanguard/db';
import {
  addUnits,
  assetName,
  distanceBetween,
  isMoving,
  nameArmy,
  nameForSize,
  positionAt,
  removeArmy,
  standingAt,
  subtractUnits,
  SUPPLY_RESOURCES,
  tileCentre,
  transferEntries,
  unitTotal,
  type ArmyState,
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
import { createArmyAccount } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { recordOf, toArmyState, type Military } from '../battles/military';
import { withMilitary } from '../world/commands';
import { newNameSeed } from '../battles/seeds';
import { buildingName } from '../buildings/construction';
import { settleBuildings } from '../buildings/jobs';
import { loadBuildings, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { inTurn } from '../world/queue';
import { publishToPlayer } from '../realtime/publish';
import { nameOf, ownArmy, ownView, refuseInBattle, requireGarrison } from './orders';
import { legColumns, loadArmies, type ArmyRecord } from './records';

/**
 * Forming and changing armies (spec 12.3). Deploying, splitting, reinforcing,
 * merging and stationing are one operation: units go from one holder to
 * another, at least one of which is an army. Doing them all here means there
 * is one set of rules, and one place that could ever lose a soldier.
 *
 * It is also the only time when a name follows the size of an army. Losses in
 * battle do not change it: what is left of a company is still that company.
 */

/** One side of a movement of units, checked. */
interface Holder {
  accountId: string;
  position: MapPoint;
  label: string;
  army?: ArmyState;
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
  return inTurn(ctx, async (tx) => {
    let createdId = '';
    const military = await withMilitary(ctx, tx, world.id, async (m) => {
      const [source] = await loadHolders(ctx, tx, m, playerId, [from]);
      if (!source) throw new Error('Source of the units was not loaded');

      const { maxPerPlayer } = ctx.definitions.config.army;
      const active = [...m.state.armies.values()].filter((a) => a.ownerId === playerId);
      if (active.length >= maxPerPlayer) {
        throw new AppError(
          409,
          'ARMY_LIMIT_REACHED',
          `You can have at most ${maxPerPlayer} armies at once.`,
        );
      }
      const army = await insertArmy(tx, m, playerId, source, unitTotal(units));
      createdId = army.id;
      const target: Holder = {
        accountId: m.records.get(army.id)?.inventoryAccountId ?? '',
        position: source.position,
        label: nameOf(m, army),
        army,
      };
      await moveUnits(ctx, tx, m, playerId, 'ARMY_DEPLOYED', source, target, units);
      if (source.army && unitTotal(source.army.units) === 0) {
        throw new AppError(409, 'ARMY_WOULD_BE_EMPTY', 'Leave at least one unit behind.');
      }
    });
    return ownView(military, createdId);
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
  await inTurn(ctx, (tx) =>
    withMilitary(ctx, tx, world.id, async (m) => {
      const [source, target] = await loadHolders(ctx, tx, m, playerId, [from, to]);
      if (!source || !target) throw new Error('Both sides of the transfer must be loaded');
      const range = ctx.definitions.config.army.interactionRange;
      if (distanceBetween(source.position, target.position) > range) {
        throw new AppError(
          409,
          'OUT_OF_RANGE',
          `They must be within ${range} ${range === 1 ? 'tile' : 'tiles'} of each other.`,
        );
      }
      await moveUnits(ctx, tx, m, playerId, 'ARMY_UNITS_MOVED', source, target, units);
    }),
  );
}

function requireUnits(ctx: GameContext, units: AssetAmounts): void {
  for (const id of Object.keys(units)) {
    if (!ctx.definitions.units.has(id)) {
      throw new AppError(400, 'UNKNOWN_UNIT', `"${id}" is not a unit.`);
    }
  }
}

/** Finds the holders, locks the buildings, and checks that units can change hands there. */
async function loadHolders(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  playerId: string,
  refs: readonly UnitHolder[],
): Promise<Holder[]> {
  const { worldId, now } = military;
  const buildingIds = refs.filter((r) => r.type === 'building').map((r) => r.id);
  const lockedBuildings =
    buildingIds.length === 0
      ? []
      : await loadBuildings(
          tx,
          and(
            eq(buildings.worldId, worldId),
            eq(buildings.ownerPlayerId, playerId),
            inArray(buildings.id, buildingIds),
          ),
          { lock: true },
        );

  const holders = refs.map((ref): Holder => {
    if (ref.type === 'army') {
      const army = ownArmy(military, playerId, ref.id);
      refuseInBattle(military, army);
      const label = nameOf(military, army);
      if (isMoving(army.leg, now)) {
        throw new AppError(409, 'ARMY_MOVING', `${label} must stand still first.`);
      }
      const accountId = military.records.get(army.id)?.inventoryAccountId ?? '';
      return { accountId, position: positionAt(army.leg, now), label, army };
    }
    const building = lockedBuildings.find((b) => b.id === ref.id);
    if (!building) throw new AppError(404, 'BUILDING_NOT_FOUND', 'You have no such building.');
    requireGarrison(
      ctx,
      { type: building.buildingType, activeFrom: building.constructionCompletesAt.getTime() },
      now,
    );
    return {
      accountId: building.inventoryAccountId,
      position: tileCentre({ x: building.tileX, y: building.tileY }),
      label: `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`,
      building,
    };
  });
  // Soldiers whose training is due can be deployed at once.
  await settleBuildings(ctx, tx, lockedBuildings, now);
  return holders;
}

/** Adds an army that is about to receive its first units. */
async function insertArmy(
  tx: Transaction,
  military: Military,
  playerId: string,
  source: Holder,
  size: number,
): Promise<ArmyState> {
  const record = await insertArmyRow(tx, military, size, {
    ownerPlayerId: playerId,
    ...legColumns(standingAt(source.position, military.now)),
    // Splitting off changes nothing about a truce.
    engageableFrom: new Date(source.army?.engageableFrom ?? military.now),
    victoryBattleId: source.army?.victoryBattleId ?? null,
    stance: source.army?.stance ?? 'standard',
    raiding: source.army?.raiding ?? false,
  });
  const army = toArmyState({
    army: record,
    units: {},
    supplies: { ammunition: 0, fuel: 0, shells: 0 },
  });
  military.state.armies.set(army.id, army);
  return army;
}

/** Adds the row and the account of an army, with a random name for the size it will have. */
export async function insertArmyRow(
  tx: Transaction,
  military: Military,
  size: number,
  army: Omit<typeof armies.$inferInsert, 'worldId' | 'name' | 'inventoryAccountId'>,
): Promise<ArmyRecord> {
  const { records, worldId } = military;
  const [created] = await tx
    .insert(armies)
    .values({
      ...army,
      worldId,
      name: randomName(military, army.ownerPlayerId, size),
      inventoryAccountId: await createArmyAccount(tx, worldId),
    })
    .returning({ id: armies.id });
  const [record] = created ? await loadArmies(tx, eq(armies.id, created.id)) : [];
  if (!record) throw new Error('New army could not be read back');
  records.set(record.id, record);
  return record;
}

/** A name that differs from those of the owner's other armies. */
export function randomName(
  { records, state, simulation }: Military,
  ownerId: string,
  size: number,
): string {
  const taken = [...records.values()]
    .filter((a) => a.ownerPlayerId === ownerId && state.armies.has(a.id))
    .map((a) => a.name);
  return nameArmy(simulation.registry, size, newNameSeed(), taken);
}

/** Changes the name of an army. Everyone hears about it when the command ends. */
export async function setArmyName(
  tx: Transaction,
  military: Military,
  armyId: string,
  name: string,
): Promise<void> {
  const record = recordOf(military, armyId);
  if (record.name === name) return;
  record.name = name;
  await tx.update(armies).set({ name }).where(eq(armies.id, armyId));
  military.state.changedArmies.add(armyId);
}

/** Moves the units in the ledger and in the simulation. An army left empty is disbanded. */
async function moveUnits(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  playerId: string,
  type: 'ARMY_DEPLOYED' | 'ARMY_UNITS_MOVED',
  from: Holder,
  to: Holder,
  units: AssetAmounts,
): Promise<void> {
  const { state, worldId, now } = military;
  const moved = Object.entries(units)
    .map(([id, n]) => `${n} × ${assetName(ctx.definitions, id)}`)
    .join(', ');
  const army = to.army ?? from.army;
  await postTransaction(tx, {
    worldId,
    type,
    actorPlayerId: playerId,
    ...(army && { reference: { type: 'army', id: army.id } }),
    description: `Moved ${moved} from ${from.label} to ${to.label}`,
    gameTime: now,
    entries: transferEntries(from.accountId, to.accountId, units),
  });
  if (from.army) {
    moveSupplies(military, playerId, from.army, to.army, unitTotal(units));
    from.army.units = subtractUnits(from.army.units, units);
    // Those who leave do so unhurt, and take no wounds with them.
    for (const id of Object.keys(from.army.wounds)) {
      if (!from.army.units[id]) delete from.army.wounds[id];
    }
  }
  if (to.army) to.army.units = addUnits(to.army.units, units);
  for (const holder of [from, to]) {
    if (holder.army) {
      const { id } = holder.army;
      const size = unitTotal(holder.army.units);
      if (size === 0) removeArmy(state, id);
      else {
        state.changedArmies.add(id);
        const { name } = recordOf(military, id);
        await setArmyName(tx, military, id, nameForSize(ctx.definitions, name, size));
      }
    }
    if (holder.building) {
      await publishToPlayer(tx, playerId, 'player.building.changed', {
        buildingId: holder.building.id,
      });
    }
  }
}

/**
 * Units that leave an army take their share of its supplies with them; the last
 * ones take everything. What goes into a building goes back to the inventory.
 * Only the state changes here: the ledger follows when the command ends.
 */
function moveSupplies(
  military: Military,
  playerId: string,
  from: ArmyState,
  to: ArmyState | undefined,
  leaving: number,
): void {
  const size = unitTotal(from.units);
  const into = to ? to.supplies : military.state.stores.get(playerId);
  if (!into) return;
  const gained = { ...into };
  const kept = { ...from.supplies };
  for (const resource of SUPPLY_RESOURCES) {
    const share = Math.floor((from.supplies[resource] * leaving) / size);
    kept[resource] -= share;
    gained[resource] += share;
  }
  from.supplies = kept;
  if (to) to.supplies = gained;
  else military.state.stores.set(playerId, gained);
}
