import { type ArmyRow, type DbExecutor } from '@vanguard/db';
import {
  healedWounds,
  researchEffects,
  splitContents,
  SUPPLY_RESOURCES,
  supplyCapacity,
  unitTotal,
  type BuildingOrder,
  type CompletedResearch,
  type DefinitionRegistry,
  type MovementLeg,
  type Supplies,
} from '@vanguard/game-engine';
import type { Army, AssetBalances } from '@vanguard/shared';
import { getBalancesByAccount } from '../assets/accounts';
import { byId } from '../buildings/records';
import { memoryOf } from '../world/memory';

/** An army row together with its owner's name and colour. */
export interface ArmyRecord extends ArmyRow {
  ownerName: string;
  ownerColour: number;
}

/** Active armies, ordered by id. Changing them requires `withMilitary`. */
export async function loadArmies(
  db: DbExecutor,
  { id, worldId }: { id?: string; worldId?: string },
): Promise<ArmyRecord[]> {
  const memory = memoryOf(db);
  const { armies } = memory;
  const found =
    id !== undefined
      ? [armies.get(id)].filter((a) => a !== undefined)
      : worldId !== undefined
        ? armies.by('world', worldId)
        : armies.all();
  return found.sort(byId).map((army) => {
    const { name: ownerName, colour: ownerColour } = memory.player(army.ownerPlayerId);
    return { ...army, ownerName, ownerColour };
  });
}

/** "Bob's Phoenix Platoon", for an army that is called "The Phoenix Platoon". */
export const foreignArmyName = (army: Pick<ArmyRecord, 'name' | 'ownerName'>) =>
  `${army.ownerName}'s ${army.name.replace(/^the (?=.)/i, '')}`;

type Travelling = Pick<
  ArmyRow,
  'startX' | 'startY' | 'destinationX' | 'destinationY' | 'departureAt' | 'arrivalAt' | 'via'
>;

/** Of an army, or of a convoy. */
export const legOf = (army: Travelling): MovementLeg => ({
  start: { x: army.startX, y: army.startY },
  destination: { x: army.destinationX, y: army.destinationY },
  departureAt: army.departureAt.getTime(),
  arrivalAt: army.arrivalAt.getTime(),
  ...(army.via.length > 0 && { via: army.via }),
});

export const legColumns = ({
  start,
  destination,
  departureAt,
  arrivalAt,
  via = [],
}: MovementLeg) => ({
  via: [...via],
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

/** What an army's account holds: its soldiers, and what they take along. */
export interface Holdings {
  units: AssetBalances;
  supplies: Supplies;
}

export function holdingsOf(definitions: DefinitionRegistry, balances: AssetBalances): Holdings {
  const { units, goods } = splitContents(definitions, balances);
  return { units, supplies: suppliesIn(goods) };
}

export const suppliesIn = (balances: AssetBalances): Supplies => ({
  ammunition: balances.ammunition ?? 0,
  fuel: balances.fuel ?? 0,
  shells: balances.shells ?? 0,
});

/** What it takes to show an army to its owner. */
export interface OwnerView {
  definitions: DefinitionRegistry;
  /** The owner's completed research. */
  research: readonly CompletedResearch[];
  /** Game time, ms. */
  now: number;
}

/** What only the owner of an army is told. */
function privateView(army: ArmyRecord, holdings: Holdings, view: OwnerView) {
  const { definitions, research, now } = view;
  const { supplyCapacityPercent, digInMinutes } = researchEffects(definitions, research, now);
  const capacity = supplyCapacity(definitions, holdings.units, supplyCapacityPercent);
  return {
    units: holdings.units,
    pursuingArmyId: army.pursuitTargetArmyId,
    joiningBattleId: army.joinBattleId,
    target: targetOf(army),
    stance: army.stance,
    wounds: healedWounds(definitions, holdings.units, army.wounds, army.woundedAt.getTime(), now),
    supplies: {
      carried: Object.fromEntries(
        SUPPLY_RESOURCES.map((r) => [r, holdings.supplies[r]]),
      ) as unknown as Supplies,
      capacity,
    },
    bombarding: army.bombard,
    safeConductFrom: army.safeConductPlayerId,
    raidingConvoyId: army.targetConvoyId,
    raiding: army.raiding,
    escortingConvoyId: army.escortConvoyId,
    dugInAt: army.battleId
      ? null
      : new Date(army.arrivalAt.getTime() + digInMinutes * 60_000).toISOString(),
  };
}

const HIDDEN = {
  units: null,
  pursuingArmyId: null,
  joiningBattleId: null,
  target: null,
  stance: null,
  wounds: null,
  supplies: null,
  bombarding: null,
  dugInAt: null,
  safeConductFrom: null,
  raidingConvoyId: null,
  raiding: null,
  escortingConvoyId: null,
};

/** An army as its owner sees it, or as everyone does: without its composition. */
export function toArmy(army: ArmyRecord, holdings: Holdings, owner: OwnerView | null): Army {
  const { start, destination, via } = legOf(army);
  return {
    ...(owner ? privateView(army, holdings, owner) : HIDDEN),
    id: army.id,
    ownerId: army.ownerPlayerId,
    ownerName: army.ownerName,
    ownerColour: army.ownerColour,
    name: army.name,
    size: unitTotal(holdings.units),
    start,
    destination,
    ...(via && { via: [...via] }),
    departureAt: army.departureAt.toISOString(),
    arrivalAt: army.arrivalAt.toISOString(),
    battleId: army.battleId,
    engageableFrom: army.engageableFrom.toISOString(),
    attackingBuildingId: army.nextStrikeAt ? army.targetBuildingId : null,
  };
}

/** Adds the units and supplies of each army. */
export async function withHoldings(
  definitions: DefinitionRegistry,
  db: DbExecutor,
  records: readonly ArmyRecord[],
): Promise<(Holdings & { army: ArmyRecord })[]> {
  const balances = await getBalancesByAccount(
    db,
    records.map((a) => a.inventoryAccountId),
  );
  return records.map((army) => ({
    army,
    ...holdingsOf(definitions, balances.get(army.inventoryAccountId) ?? {}),
  }));
}
