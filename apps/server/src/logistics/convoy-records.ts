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
  escortConvoy,
  instanceTransferEntries,
  isKeep,
  isStranded,
  isWarehouse,
  tileCentre,
  transferEntries,
  type ArmyState,
  type ConvoyOccurrence,
  type ConvoyState,
  type JournalEntry,
  type MapPoint,
} from '@vanguard/game-engine';
import type { Convoy } from '@vanguard/shared';
import { addRow, changeRow, memoryOf } from '../world/memory';
import { foreignArmyName, legColumns, legOf } from '../armies/records';
import {
  createConvoyAccount,
  findPlayerAccountId,
  getBalances,
  getBalancesByAccount,
} from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import { recordOf, type Military } from '../battles/military';
import { buildingName } from '../buildings/construction';
import { byId, loadBuildings, type BuildingRecord } from '../buildings/records';
import type { GameContext } from '../context';
import { publishChange, publishStocks, publishToPlayer } from '../realtime/publish';
import { noRoomFor, storeLoot, type StoredLoot } from './loot';
import { recallEscort } from './escorts';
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
        leg: legOf(c),
        goods: { ...goods.get(c.inventoryAccountId) },
        trophies: trophies.filter((t) => t.accountId === c.inventoryAccountId).length,
        isPlunder: c.kind === 'plunder',
        destinationId: c.toBuildingId,
        originId: c.fromBuildingId,
        raidableFrom: c.raidableFrom.getTime(),
        safeFrom: c.safeFromPlayerId,
        tolledBy: [...c.tolledBy],
      },
    ]),
  );
}

/** A convoy as its owner sees it, with what it carries, or as everyone does. */
export function toConvoy(
  db: DbExecutor,
  record: ConvoyRecord,
  state: ConvoyState,
  /** For the owner. */
  trophies: readonly AssetInstanceRow[] | null,
): Convoy {
  const store = memoryOf(db).buildings.get(state.destinationId);
  return {
    id: record.id,
    ownerId: record.ownerPlayerId,
    ownerName: record.ownerName,
    ownerColour: record.ownerColour,
    start: state.leg.start,
    destination: state.leg.destination,
    ...(state.leg.via && { via: [...state.leg.via] }),
    stranded: !!store && isStranded(state.leg, tileCentre({ x: store.tileX, y: store.tileY })),
    departureAt: new Date(state.leg.departureAt).toISOString(),
    arrivalAt: new Date(state.leg.arrivalAt).toISOString(),
    raidableFrom: new Date(state.raidableFrom).toISOString(),
    size: countOf(state.goods) + state.trophies,
    kind: trophies && record.kind,
    toBuildingId: trophies && state.destinationId,
    scheduleId: trophies && record.scheduleId,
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
  /** The schedule that it leaves by. */
  scheduleId?: string;
  /** An army that stands at the store, and goes along. */
  escort?: ArmyState;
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
    isPlunder: convoy.kind === 'plunder',
    destinationId: convoy.to.id,
    originId:
      [...state.buildings.values()].find(
        (b) =>
          Math.floor(b.position.x) === Math.floor(convoy.from.x) &&
          Math.floor(b.position.y) === Math.floor(convoy.from.y),
      )?.id ?? null,
    raidableFrom: now,
    safeFrom: convoy.safeFrom ?? null,
    tolledBy: [],
  };
  if (isStranded(leg, convoy.to.position)) {
    await publishToPlayer(tx, convoy.ownerId, 'player.notification', {
      message: `There is no way over land to where your convoy is going. It goes as far as it can, waits at (${Math.floor(leg.destination.x)}, ${Math.floor(leg.destination.y)}), and then turns back.`,
    });
  }
  const record = await insertConvoy(tx, worldId, created, {
    kind: convoy.kind,
    tradeOfferId: convoy.tradeOfferId ?? null,
    scheduleId: convoy.scheduleId ?? null,
  });
  convoyRecords.set(id, record);
  state.convoys.set(id, created);
  state.changedConvoys.add(id);
  if (convoy.escort) escortConvoy(simulation, state, convoy.escort, created, now);
  return record;
}

async function insertConvoy(
  tx: Transaction,
  worldId: string,
  state: ConvoyState,
  about: Pick<ConvoyRow, 'kind' | 'tradeOfferId' | 'scheduleId'>,
): Promise<ConvoyRecord> {
  addRow(tx, convoys, {
    ...about,
    ...columnsOf(state),
    id: state.id,
    worldId,
    ownerPlayerId: state.ownerId,
    fromBuildingId: state.originId ?? null,
    safeFromPlayerId: state.safeFrom,
    inventoryAccountId: await createConvoyAccount(tx, worldId),
  });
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
    changeRow(tx, convoys, id, columnsOf(convoy));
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
      const { building, name } = await placeOf(event.buildingId);
      const to = military.state.convoys.get(record.id);
      const goal = tileCentre({ x: building.tileX, y: building.tileY });
      const blocked = to && isStranded(to.leg, goal) ? ' There is no way over land there.' : '';
      await notify(
        owner,
        `A convoy of yours has lost its destination and turns to ${name}.${blocked}`,
      );
      return;
    }
    case 'convoy_turned_back': {
      const { name } = await placeOf(event.buildingId);
      await notify(owner, `A convoy of yours found no way on, and is turning back to ${name}.`);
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
      const takes =
        place &&
        (isWarehouse(ctx.definitions, place.building.buildingType) ||
          // Only a trade that it has ordered is ever sent to a trading post (spec 10.7).
          !!ctx.definitions.buildings.get(place.building.buildingType)?.tradeOrders);
      const into = takes ? place.building.inventoryAccountId : mainAccountId;
      const goods = await getBalances(tx, record.inventoryAccountId);
      const trophies = await loadTrophiesIn(tx, [record.inventoryAccountId]);
      const where = place?.name ?? 'your main inventory';
      // Plunder has to find room. Everything else had it when it was sent, or has lost its store.
      const loot =
        record.kind === 'plunder' && (into === mainAccountId || isKeepAt(ctx, place))
          ? await storeLoot(ctx, tx, {
              worldId,
              playerId: owner,
              fromAccountId: record.inventoryAccountId,
              goods,
              place: { x: record.destinationX, y: record.destinationY },
              now: event.at,
              arrivingId: record.id,
            })
          : null;
      const load = describeCargo(ctx.definitions, {
        goods: loot?.stored ?? goods,
        trophyIds: trophies.map((t) => t.id),
      });
      await postTransaction(tx, {
        worldId,
        type: 'CONVOY_ARRIVED',
        actorPlayerId: null,
        reference,
        description: `A convoy arrived at ${where}`,
        gameTime: event.at,
        entries: [
          ...(loot?.entries ?? transferEntries(record.inventoryAccountId, into, goods)),
          ...trophies.flatMap((t) =>
            instanceTransferEntries(record.inventoryAccountId, into, t.assetDefinitionId, t.id),
          ),
        ],
      });
      changeRow(tx, convoys, record.id, { status: 'arrived' });
      if (loot) {
        await loot.announce();
      } else if (into === mainAccountId) {
        const balances = await getBalances(tx, mainAccountId);
        await publishToPlayer(tx, owner, 'player.assets.changed', { balances });
      } else if (event.buildingId) {
        await publishToPlayer(tx, owner, 'player.building.changed', {
          buildingId: event.buildingId,
        });
      }
      if (record.scheduleId) {
        // It comes again and again, so nobody has to be told.
        const schedule = memoryOf(tx).schedules.get(record.scheduleId);
        if (schedule) recallEscort(tx, military, schedule);
        return;
      }
      await notify(
        owner,
        `A convoy arrived at ${where}${load && `: ${load}`}.${loot ? noRoomFor(ctx, loot.lost) : ''}`,
      );
      return;
    }
    case 'convoy_raided': {
      const raider = recordOf(military, event.armyId);
      let entries: JournalEntry[];
      let loot: StoredLoot | null = null;
      if (event.plunder) {
        const plunder = await insertConvoy(tx, worldId, event.plunder, {
          kind: 'plunder',
          tradeOfferId: null,
          scheduleId: null,
        });
        convoyRecords.set(plunder.id, plunder);
        entries = transferEntries(
          record.inventoryAccountId,
          plunder.inventoryAccountId,
          event.taken,
        );
      } else {
        loot = await storeLoot(ctx, tx, {
          worldId,
          playerId: raider.ownerPlayerId,
          fromAccountId: record.inventoryAccountId,
          goods: event.taken,
          place: { x: record.startX, y: record.startY },
          now: event.at,
        });
        ({ entries } = loot);
      }
      await postTransaction(tx, {
        worldId,
        type: 'CONVOY_RAIDED',
        actorPlayerId: raider.ownerPlayerId,
        reference,
        description: `${foreignArmyName(raider)} raided a convoy of ${record.ownerName}`,
        gameTime: event.at,
        entries,
      });
      if (event.emptied) {
        changeRow(tx, convoys, record.id, { status: 'plundered' });
      }
      const load = describeCargo(ctx.definitions, { goods: event.taken, trophyIds: [] });
      await notify(owner, `${foreignArmyName(raider)} raided your convoy and took ${load}.`);
      await notify(
        raider.ownerPlayerId,
        `${raider.name} raided a convoy of ${record.ownerName}: ${load}.${
          loot ? noRoomFor(ctx, loot.lost) : ' The plunder is on its way home.'
        }`,
      );
      await loot?.announce();
    }
  }
}

const isKeepAt = (ctx: GameContext, place: { building: BuildingRecord } | null): boolean =>
  place !== null && isKeep(ctx.definitions, place.building.buildingType);

async function mainAccountOf(tx: Transaction, worldId: string, playerId: string): Promise<string> {
  const accountId = await findPlayerAccountId(tx, worldId, playerId);
  if (!accountId) throw new Error(`Player ${playerId} has no account`);
  return accountId;
}
