import { eq } from 'drizzle-orm';
import {
  convoys,
  type AssetInstanceRow,
  type ConvoyRow,
  type DbExecutor,
  type Transaction,
} from '@vanguard/db';
import {
  convoyLeg,
  countOf,
  instanceTransferEntries,
  isWarehouse,
  transferEntries,
  type ConvoyOccurrence,
  type ConvoyState,
  type MapPoint,
} from '@vanguard/game-engine';
import type { Convoy } from '@vanguard/shared';
import { memoryOf, remember } from '../world/memory';
import { foreignArmyName, legColumns } from '../armies/records';
import {
  createConvoyAccount,
  findPlayerAccountId,
  getBalances,
  getBalancesByAccount,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { recordOf, type Military } from '../battles/military';
import { buildingName } from '../buildings/construction';
import { byId, loadBuildings } from '../buildings/records';
import type { GameContext } from '../context';
import { publishChange, publishStocks, publishToPlayer } from '../realtime/publish';
import { describeCargo } from './stock';

/** Convoys in the database, and what the simulation does with them (spec 8.10). */

/** A convoy row together with its owner's name and colour. */
export interface ConvoyRecord extends ConvoyRow {
  ownerName: string;
  ownerColour: number;
}

/** Convoys on their way, ordered by id. Changing them requires `withMilitary`. */
export async function loadConvoys(
  db: DbExecutor,
  { id, worldId }: { id?: string; worldId?: string },
): Promise<ConvoyRecord[]> {
  const memory = memoryOf(db);
  const { convoys } = memory;
  const found =
    id !== undefined
      ? [convoys.get(id)].filter((c) => c !== undefined)
      : worldId !== undefined
        ? convoys.by('world', worldId)
        : convoys.all();
  return found.sort(byId).map((convoy) => {
    const { name: ownerName, colour: ownerColour } = memory.player(convoy.ownerPlayerId);
    return { ...convoy, ownerName, ownerColour };
  });
}

/** Everything unique in these accounts, the oldest first. */
export async function loadTrophiesIn(
  db: DbExecutor,
  accountIds: readonly string[],
): Promise<AssetInstanceRow[]> {
  const { instances } = memoryOf(db);
  return [...new Set(accountIds)]
    .flatMap((id) => instances.by('account', id))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b));
}

/** Convoys as the simulation sees them. */
export async function loadConvoyStates(
  db: DbExecutor,
  records: readonly ConvoyRecord[],
): Promise<Map<string, ConvoyState>> {
  const accounts = records.map((c) => c.inventoryAccountId);
  const goods = await getBalancesByAccount(db, accounts);
  const trophies = await loadTrophiesIn(db, accounts);
  return new Map(
    records.map((c) => [
      c.id,
      {
        id: c.id,
        ownerId: c.ownerPlayerId,
        leg: {
          start: { x: c.startX, y: c.startY },
          destination: { x: c.destinationX, y: c.destinationY },
          departureAt: c.departureAt.getTime(),
          arrivalAt: c.arrivalAt.getTime(),
        },
        goods: { ...goods.get(c.inventoryAccountId) },
        trophies: trophies.filter((t) => t.accountId === c.inventoryAccountId).length,
        destinationId: c.toBuildingId,
        raidableFrom: c.raidableFrom.getTime(),
        safeFrom: c.safeFromPlayerId,
        tolledBy: [...c.tolledBy],
      },
    ]),
  );
}

/** A convoy as its owner sees it, with what it carries, or as everyone does. */
export function toConvoy(
  record: ConvoyRecord,
  state: ConvoyState,
  /** For the owner. */
  trophies: readonly AssetInstanceRow[] | null,
): Convoy {
  return {
    id: record.id,
    ownerId: record.ownerPlayerId,
    ownerName: record.ownerName,
    ownerColour: record.ownerColour,
    start: state.leg.start,
    destination: state.leg.destination,
    departureAt: new Date(state.leg.departureAt).toISOString(),
    arrivalAt: new Date(state.leg.arrivalAt).toISOString(),
    raidableFrom: new Date(state.raidableFrom).toISOString(),
    size: countOf(state.goods) + state.trophies,
    kind: trophies && record.kind,
    toBuildingId: trophies && state.destinationId,
    goods: trophies && state.goods,
    trophies:
      trophies &&
      trophies
        .filter((t) => t.accountId === record.inventoryAccountId)
        .map((t) => ({
          instanceId: t.id,
          assetId: t.assetDefinitionId,
          properties: t.instanceProperties,
        })),
  };
}

export interface NewConvoy {
  ownerId: string;
  kind: ConvoyRow['kind'];
  from: MapPoint;
  to: { id: string; position: MapPoint };
  goods: Record<string, number>;
  trophies: number;
  tradeOfferId?: string;
  safeFrom?: string;
}

/**
 * Puts a new convoy on the road. The caller moves what it carries into the
 * account of the record that is returned.
 */
export async function launchConvoy(
  tx: Transaction,
  { state, simulation, worldId, convoyRecords, now }: Military,
  convoy: NewConvoy,
): Promise<ConvoyRecord> {
  const leg = convoyLeg(simulation, state, convoy.ownerId, convoy.from, convoy.to.position, now);
  const id = simulation.newId();
  const created: ConvoyState = {
    id,
    ownerId: convoy.ownerId,
    leg,
    goods: { ...convoy.goods },
    trophies: convoy.trophies,
    destinationId: convoy.to.id,
    raidableFrom: now,
    safeFrom: convoy.safeFrom ?? null,
    tolledBy: [],
  };
  const record = await insertConvoy(tx, worldId, created, {
    kind: convoy.kind,
    tradeOfferId: convoy.tradeOfferId ?? null,
  });
  convoyRecords.set(id, record);
  state.convoys.set(id, created);
  state.changedConvoys.add(id);
  return record;
}

async function insertConvoy(
  tx: Transaction,
  worldId: string,
  state: ConvoyState,
  about: Pick<ConvoyRow, 'kind' | 'tradeOfferId'>,
): Promise<ConvoyRecord> {
  await remember(
    tx,
    convoys,
    tx
      .insert(convoys)
      .values({
        ...about,
        ...columnsOf(state),
        id: state.id,
        worldId,
        ownerPlayerId: state.ownerId,
        safeFromPlayerId: state.safeFrom,
        inventoryAccountId: await createConvoyAccount(tx, worldId),
      })
      .returning(),
  );
  const [record] = await loadConvoys(tx, { id: state.id });
  if (!record) throw new Error('New convoy could not be read back');
  return record;
}

const columnsOf = (state: ConvoyState) => ({
  ...legColumns(state.leg),
  toBuildingId: state.destinationId,
  raidableFrom: new Date(state.raidableFrom),
  tolledBy: [...state.tolledBy],
});

/** Stores the convoys that have changed, and tells everyone. */
export async function storeConvoys(
  tx: Transaction,
  { state, convoyRecords }: Military,
): Promise<void> {
  for (const id of state.changedConvoys) {
    const convoy = state.convoys.get(id);
    const record = convoyRecords.get(id);
    if (!record) throw new Error(`Convoy ${id} is not loaded`);
    if (!convoy) {
      publishChange(tx, 'convoy', record);
      continue;
    }
    await remember(
      tx,
      convoys,
      tx.update(convoys).set(columnsOf(convoy)).where(eq(convoys.id, id)).returning(),
    );
    publishChange(tx, 'convoy', record);
    // Room is kept at the destination for what is on its way.
    if (convoy.destinationId) await publishStocks(tx, record.ownerPlayerId, [convoy.destinationId]);
  }
}

/** Writes the ledger and the notifications for what has happened to a convoy. */
export async function recordConvoy(
  ctx: GameContext,
  tx: Transaction,
  military: Military,
  event: ConvoyOccurrence & { at: number },
): Promise<void> {
  const { worldId, convoyRecords } = military;
  const record = convoyRecords.get(event.convoyId);
  if (!record) throw new Error(`Convoy ${event.convoyId} is not loaded`);
  const owner = record.ownerPlayerId;
  const reference = { type: 'convoy', id: record.id };
  const notify = (playerId: string, message: string) =>
    publishToPlayer(tx, playerId, 'player.notification', { message });
  const placeOf = async (buildingId: string) => {
    const [b] = await loadBuildings(tx, { id: buildingId });
    if (!b) throw new Error(`Building ${buildingId} is not standing`);
    return { building: b, name: `${b.name ?? buildingName(ctx, b)} at (${b.tileX}, ${b.tileY})` };
  };

  switch (event.type) {
    case 'convoy_redirected': {
      const { name } = await placeOf(event.buildingId);
      await notify(owner, `A convoy of yours has lost its destination and turns to ${name}.`);
      return;
    }
    case 'convoy_tolled': {
      const { building, name } = await placeOf(event.buildingId);
      const load = describeCargo(ctx.definitions, { goods: event.taken, trophyIds: [] });
      await postTransaction(tx, {
        worldId,
        type: 'TOLL',
        actorPlayerId: null,
        reference,
        description: `Toll of a convoy of ${record.ownerName} at ${name}`,
        gameTime: event.at,
        entries: transferEntries(
          record.inventoryAccountId,
          building.inventoryAccountId,
          event.taken,
        ),
      });
      await notify(owner, `Your convoy paid ${building.ownerName} a toll: ${load}.`);
      await notify(
        building.ownerPlayerId,
        `A convoy of ${record.ownerName} paid a toll at ${name}: ${load}.`,
      );
      await publishToPlayer(tx, building.ownerPlayerId, 'player.building.changed', {
        buildingId: building.id,
      });
      return;
    }
    case 'convoy_arrived': {
      const place = event.buildingId === null ? null : await placeOf(event.buildingId);
      const mainAccountId = await mainAccountOf(tx, worldId, owner);
      const into =
        place && isWarehouse(ctx.definitions, place.building.buildingType)
          ? place.building.inventoryAccountId
          : mainAccountId;
      const goods = await getBalances(tx, record.inventoryAccountId);
      const trophies = await loadTrophiesIn(tx, [record.inventoryAccountId]);
      const where = place?.name ?? 'your main inventory';
      const load = describeCargo(ctx.definitions, { goods, trophyIds: trophies.map((t) => t.id) });
      await postTransaction(tx, {
        worldId,
        type: 'CONVOY_ARRIVED',
        actorPlayerId: null,
        reference,
        description: `A convoy arrived at ${where}`,
        gameTime: event.at,
        entries: [
          ...transferEntries(record.inventoryAccountId, into, goods),
          ...trophies.flatMap((t) =>
            instanceTransferEntries(record.inventoryAccountId, into, t.assetDefinitionId, t.id),
          ),
        ],
      });
      await remember(
        tx,
        convoys,
        tx.update(convoys).set({ status: 'arrived' }).where(eq(convoys.id, record.id)).returning(),
      );
      if (into === mainAccountId) {
        const balances = await getBalances(tx, mainAccountId);
        await publishToPlayer(tx, owner, 'player.assets.changed', { balances });
      } else if (event.buildingId) {
        await publishToPlayer(tx, owner, 'player.building.changed', {
          buildingId: event.buildingId,
        });
      }
      await notify(owner, `A convoy arrived at ${where}: ${load}.`);
      return;
    }
    case 'convoy_raided': {
      const raider = recordOf(military, event.armyId);
      let into: string;
      if (event.plunder) {
        const plunder = await insertConvoy(tx, worldId, event.plunder, {
          kind: 'plunder',
          tradeOfferId: null,
        });
        convoyRecords.set(plunder.id, plunder);
        into = plunder.inventoryAccountId;
      } else {
        into = await mainAccountOf(tx, worldId, raider.ownerPlayerId);
      }
      await postTransaction(tx, {
        worldId,
        type: 'CONVOY_RAIDED',
        actorPlayerId: raider.ownerPlayerId,
        reference,
        description: `${foreignArmyName(raider)} raided a convoy of ${record.ownerName}`,
        gameTime: event.at,
        entries: transferEntries(record.inventoryAccountId, into, event.taken),
      });
      if (event.emptied) {
        await remember(
          tx,
          convoys,
          tx
            .update(convoys)
            .set({ status: 'plundered' })
            .where(eq(convoys.id, record.id))
            .returning(),
        );
      }
      const load = describeCargo(ctx.definitions, { goods: event.taken, trophyIds: [] });
      await notify(owner, `${foreignArmyName(raider)} raided your convoy and took ${load}.`);
      await notify(
        raider.ownerPlayerId,
        `${raider.name} raided a convoy of ${record.ownerName}: ${load}.${
          event.plunder ? ' The plunder is on its way home.' : ''
        }`,
      );
      if (!event.plunder) {
        const balances = await getBalances(tx, into);
        await publishToPlayer(tx, raider.ownerPlayerId, 'player.assets.changed', { balances });
      }
    }
  }
}

async function mainAccountOf(tx: Transaction, worldId: string, playerId: string): Promise<string> {
  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  return accountId;
}
