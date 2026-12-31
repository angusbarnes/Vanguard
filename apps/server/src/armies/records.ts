import { and, asc, eq, type SQL } from 'drizzle-orm';
import { armies, players, playerSettings, type ArmyRow, type DbExecutor } from '@vanguard/db';
import type { BuildingOrder, MovementLeg } from '@vanguard/game-engine';
import type { Army, AssetBalances } from '@vanguard/shared';
import { getBalancesByAccount } from '../assets/accounts';

/** An army row together with its owner's name and colour. */
export interface ArmyRecord extends ArmyRow {
  ownerName: string;
  ownerColour: number;
}

/** Loads active armies, ordered by id. Changing them requires `withMilitary`. */
export async function loadArmies(db: DbExecutor, where: SQL | undefined): Promise<ArmyRecord[]> {
  const rows = await db
    .select({
      army: armies,
      username: players.username,
      displayName: playerSettings.displayName,
      ownerColour: players.colour,
    })
    .from(armies)
    .innerJoin(players, eq(players.id, armies.ownerPlayerId))
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(and(eq(armies.status, 'active'), where))
    .orderBy(asc(armies.id));
  return rows.map((r) => ({
    ...r.army,
    ownerName: r.displayName ?? r.username,
    ownerColour: r.ownerColour,
  }));
}

/** "Bob's Phoenix Platoon", for an army that is called "The Phoenix Platoon". */
export const foreignArmyName = (army: Pick<ArmyRecord, 'name' | 'ownerName'>) =>
  `${army.ownerName}'s ${army.name.replace(/^the (?=.)/i, '')}`;

export const legOf = (army: ArmyRow): MovementLeg => ({
  start: { x: army.startX, y: army.startY },
  destination: { x: army.destinationX, y: army.destinationY },
  departureAt: army.departureAt.getTime(),
  arrivalAt: army.arrivalAt.getTime(),
});

export const legColumns = ({ start, destination, departureAt, arrivalAt }: MovementLeg) => ({
  startX: start.x,
  startY: start.y,
  destinationX: destination.x,
  destinationY: destination.y,
  departureAt: new Date(departureAt),
  arrivalAt: new Date(arrivalAt),
});

export const targetOf = (army: ArmyRow): BuildingOrder | null =>
  army.targetBuildingId && army.targetOrder
    ? { buildingId: army.targetBuildingId, order: army.targetOrder }
    : null;

const sizeOf = (units: AssetBalances) => Object.values(units).reduce((sum, n) => sum + n, 0);

/** An army as its owner sees it, or as everyone does: without its composition. */
export function toArmy(army: ArmyRecord, units: AssetBalances, forOwner: boolean): Army {
  const { start, destination } = legOf(army);
  return {
    id: army.id,
    ownerId: army.ownerPlayerId,
    ownerName: army.ownerName,
    ownerColour: army.ownerColour,
    name: army.name,
    size: sizeOf(units),
    start,
    destination,
    departureAt: army.departureAt.toISOString(),
    arrivalAt: army.arrivalAt.toISOString(),
    battleId: army.battleId,
    engageableFrom: army.engageableFrom.toISOString(),
    pursuingArmyId: forOwner ? army.pursuitTargetArmyId : null,
    joiningBattleId: forOwner ? army.joinBattleId : null,
    target: forOwner ? targetOf(army) : null,
    attackingBuildingId: army.nextStrikeAt ? army.targetBuildingId : null,
    units: forOwner ? units : null,
  };
}

/** Adds the units of each army. */
export async function withUnits(
  db: DbExecutor,
  records: readonly ArmyRecord[],
): Promise<{ army: ArmyRecord; units: AssetBalances }[]> {
  const balances = await getBalancesByAccount(
    db,
    records.map((a) => a.inventoryAccountId),
  );
  return records.map((army) => ({ army, units: balances.get(army.inventoryAccountId) ?? {} }));
}
