import { and, asc, eq, type SQL } from 'drizzle-orm';
import { armies, players, playerSettings, type ArmyRow, type DbExecutor } from '@vanguard/db';
import { positionAt, type MapPoint, type MovementLeg } from '@vanguard/game-engine';
import type { Army, AssetBalances } from '@vanguard/shared';
import { getBalancesByAccount } from '../assets/accounts';

/** An army row together with its owner's name. */
export interface ArmyRecord extends ArmyRow {
  ownerName: string;
}

/**
 * Loads active armies, ordered by id. With `lock`, the army rows are locked
 * for update. Commands lock buildings first, then armies, each in order of
 * id, so that they cannot block each other forever.
 */
export async function loadArmies(
  db: DbExecutor,
  where: SQL | undefined,
  options: { lock?: boolean } = {},
): Promise<ArmyRecord[]> {
  const query = db
    .select({
      army: armies,
      username: players.username,
      displayName: playerSettings.displayName,
    })
    .from(armies)
    .innerJoin(players, eq(players.id, armies.ownerPlayerId))
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(and(eq(armies.status, 'active'), where))
    .orderBy(asc(armies.id));
  const rows = await (options.lock ? query.for('update', { of: armies }) : query);
  return rows.map((r) => ({ ...r.army, ownerName: r.displayName ?? r.username }));
}

export const armyName = (army: { number: number }) => `Army ${army.number}`;

export const legOf = (army: ArmyRow): MovementLeg => ({
  start: { x: army.startX, y: army.startY },
  destination: { x: army.destinationX, y: army.destinationY },
  departureAt: army.departureAt.getTime(),
  arrivalAt: army.arrivalAt.getTime(),
});

export const armyPosition = (army: ArmyRow, now: number): MapPoint => positionAt(legOf(army), now);

export const legColumns = ({ start, destination, departureAt, arrivalAt }: MovementLeg) => ({
  startX: start.x,
  startY: start.y,
  destinationX: destination.x,
  destinationY: destination.y,
  departureAt: new Date(departureAt),
  arrivalAt: new Date(arrivalAt),
});

const sizeOf = (units: AssetBalances) => Object.values(units).reduce((sum, n) => sum + n, 0);

/** An army as its owner sees it, or as everyone does: without its composition. */
export function toArmy(army: ArmyRecord, units: AssetBalances, forOwner: boolean): Army {
  const { start, destination } = legOf(army);
  return {
    id: army.id,
    ownerId: army.ownerPlayerId,
    ownerName: army.ownerName,
    number: army.number,
    size: sizeOf(units),
    start,
    destination,
    departureAt: army.departureAt.toISOString(),
    arrivalAt: army.arrivalAt.toISOString(),
    units: forOwner ? units : null,
  };
}

/** Adds the units of each army. Call after locking, never before. */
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
