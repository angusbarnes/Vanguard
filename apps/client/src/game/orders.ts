import {
  distanceBetween,
  isMoving,
  strikeDamage,
  tileCentre,
  travelTime,
  type MapPoint,
} from '@vanguard/game-engine';
import type {
  Army,
  AssetBalances,
  Battle,
  BattleSide,
  Convoy,
  PublicBuilding,
  ResearchResponse,
} from '@vanguard/shared';
import { armyPosition, formatTile, legOf, speedOf, tileOf } from './armies';
import { sideOf } from './battles';
import type { MapTarget } from './bridge';
import { buildingDefinition, buildingName, definitions } from './definitions';
import { formatDuration } from './format';
import { outOfFuel } from './military';

/** What sending an army to a target on the map means. */
export type ArmyOrder =
  | { type: 'move' }
  | { type: 'station' | 'attack'; building: PublicBuilding }
  | { type: 'pursue'; army: Army }
  | { type: 'raid' | 'escort'; convoy: Convoy }
  /** `side` is null while the player still has to choose one. */
  | { type: 'join'; battle: Battle; side: BattleSide | null };

/** What orders can be about. The game state has all of it. */
export interface OrderWorld {
  worldBuildings: readonly PublicBuilding[];
  armies: readonly Army[];
  convoys: readonly Convoy[];
  battles: readonly Battle[];
}

/**
 * The target decides the order: a battle is joined, an army pursued, a convoy
 * raided or, if it is the player's own, escorted, an own garrison entered and a rival's building attacked. Anything
 * else is walked to. An army in a battle can only go away.
 */
export function orderFor(army: Army, target: MapTarget, world: OrderWorld): ArmyOrder {
  const tile = tileOf(target);
  const building = world.worldBuildings.find((b) => b.x === tile.x && b.y === tile.y);
  const isHome =
    building?.ownerId === army.ownerId &&
    building.status === 'active' &&
    buildingDefinition(building.buildingType)?.garrison;
  if (building && isHome) return { type: 'station', building };
  if (army.battleId) return { type: 'move' };

  const battle = world.battles.find((b) => b.id === target.battleId && !b.completedAt);
  if (battle) return { type: 'join', battle, side: sideOf(battle, army.ownerId) };
  const other = world.armies.find((a) => a.id === target.armyId);
  if (other) return { type: 'pursue', army: other };
  const convoy = world.convoys.find((c) => c.id === target.convoyId);
  if (convoy) return { type: convoy.ownerId === army.ownerId ? 'escort' : 'raid', convoy };
  if (building && building.ownerId !== army.ownerId) return { type: 'attack', building };
  return { type: 'move' };
}

/** "Bob's Mine (3, 4)", or without the owner for the player's own. */
export function describeBuilding(b: PublicBuilding, playerId: string): string {
  const name = `${b.name ?? buildingName(b.buildingType)} (${b.x}, ${b.y})`;
  return b.ownerId === playerId ? name : `${b.ownerName}'s ${name}`;
}

/** Game time (ms) until the building falls if nobody interferes; null if the army is too weak. */
export function siegeDuration(units: AssetBalances, building: PublicBuilding): number | null {
  const fortified = buildingDefinition(building.buildingType)?.fortified === true;
  const damage = strikeDamage(definitions, units, fortified);
  if (damage === 0) return null;
  return Math.ceil(building.health / damage) * definitions.config.siege.strikeMinutes * 60_000;
}

/** Where an order takes an army, as far as finding the way there goes. */
export interface Goal {
  to: MapPoint;
  /** How close it has to get. */
  range: number;
  /** Whether it has to end on ground it can cross: not so at a building or a battle. */
  onLand: boolean;
}

export function goalOf(target: MapPoint, order: ArmyOrder, now: number): Goal {
  const at = (to: MapPoint, range = 0, onLand = false) => ({
    to: { x: to.x, y: to.y },
    range,
    onLand,
  });
  switch (order.type) {
    case 'move':
      return at(target, 0, true);
    case 'station':
      return at(tileCentre(order.building));
    case 'attack':
      // An attack begins as soon as the building is in range.
      return at(tileCentre(order.building), definitions.config.siege.range);
    case 'pursue':
      return at(armyPosition(order.army, now));
    case 'raid':
    case 'escort':
      return at(armyPosition(order.convoy, now));
    case 'join':
      return at(order.battle.location);
  }
}

/** The way over land to a goal, by the server's reckoning (spec 12.8). */
export interface Way {
  distance: number;
  reaches: boolean;
}

/** How far an army has to go to a place, and how long that takes if it leaves now. */
export function journeyTo(
  army: Army,
  units: AssetBalances,
  to: MapPoint,
  now: number,
  research: ResearchResponse | null,
  stopShort = 0,
  /** Until it is known, the distance is as the crow flies. */
  way?: Way,
) {
  const distance =
    way?.distance ?? Math.max(0, distanceBetween(armyPosition(army, now), to) - stopShort);
  const speed = speedOf(units, research, now, outOfFuel(units, army));
  return { distance, duration: speed > 0 ? travelTime(distance, speed) : null };
}

export interface OrderPreview {
  /** "Attack Bob's Mine (3, 4)" */
  title: string;
  /** "12.0 tiles, 1h 30m, then 2h to destroy it" */
  detail: string;
  /** The word on the button that gives the order. */
  verb: string;
  hostile: boolean;
  /** It would achieve nothing. */
  futile?: boolean;
}

/** What an order would do, to be read before it is given. */
export function previewOrder(
  army: Army,
  units: AssetBalances,
  target: MapPoint,
  order: ArmyOrder,
  now: number,
  research: ResearchResponse | null,
  way?: Way,
): OrderPreview {
  const journey = () => {
    const { to, range } = goalOf(target, order, now);
    const { distance, duration } = journeyTo(army, units, to, now, research, range, way);
    const length = `${distance.toFixed(1)} tiles${duration === null ? '' : `, ${formatDuration(duration)}`}`;
    return way?.reaches === false ? `No way over land: it would stop after ${length}` : length;
  };
  switch (order.type) {
    case 'move':
      return {
        title: `${army.battleId ? 'Retreat' : 'March'} to ${formatTile(tileOf(target))}`,
        detail: journey(),
        verb: army.battleId ? 'Retreat' : 'March',
        hostile: false,
      };
    case 'station':
      return {
        title: `Go into ${describeBuilding(order.building, army.ownerId)}`,
        detail: journey(),
        verb: 'Enter',
        hostile: false,
      };
    case 'attack': {
      const name = describeBuilding(order.building, army.ownerId);
      const siege = siegeDuration(units, order.building);
      return {
        title: `Attack ${name}`,
        detail:
          siege === null
            ? 'Too weak to damage it. Engineers and guns can.'
            : `${journey()}, then ${formatDuration(siege)} to destroy it`,
        verb: 'Attack',
        hostile: true,
        ...(siege === null && { futile: true }),
      };
    }
    case 'pursue': {
      const { army: other } = order;
      return {
        title: `Pursue ${other.name}`,
        detail: `${other.ownerName}, ${other.size.toLocaleString()} units. ${journey()}`,
        verb: 'Pursue',
        hostile: true,
      };
    }
    case 'raid':
      return {
        title: `Raid ${order.convoy.ownerName}'s convoy`,
        detail: `${order.convoy.size.toLocaleString()} goods. ${journey()}`,
        verb: 'Raid',
        hostile: true,
      };
    case 'escort':
      return {
        title: 'Escort your convoy',
        detail: `${order.convoy.size.toLocaleString()} goods. ${journey()}`,
        verb: 'Escort',
        hostile: false,
      };
    case 'join':
      return {
        title: order.side ? `Reinforce the ${order.battle.name}` : `Join the ${order.battle.name}`,
        detail: journey(),
        verb: 'Join',
        hostile: true,
      };
  }
}

/** The commands that orders turn into. */
interface OrderCommands {
  moveArmy: (id: string, to: MapPoint) => Promise<void>;
  stationArmy: (id: string, buildingId: string) => Promise<void>;
  attackBuilding: (id: string, buildingId: string) => Promise<void>;
  pursueArmy: (id: string, armyId: string) => Promise<void>;
  raidConvoy: (id: string, convoyId: string) => Promise<void>;
  escortConvoy: (id: string, convoyId: string) => Promise<void>;
  joinBattle: (id: string, request: { armyId: string; side: BattleSide }) => Promise<void>;
}

export function giveOrder(
  game: OrderCommands,
  armyId: string,
  target: MapPoint,
  order: ArmyOrder,
): Promise<void> {
  switch (order.type) {
    case 'move':
      return game.moveArmy(armyId, { x: target.x, y: target.y });
    case 'station':
      return game.stationArmy(armyId, order.building.id);
    case 'attack':
      return game.attackBuilding(armyId, order.building.id);
    case 'pursue':
      return game.pursueArmy(armyId, order.army.id);
    case 'raid':
      return game.raidConvoy(armyId, order.convoy.id);
    case 'escort':
      return game.escortConvoy(armyId, order.convoy.id);
    case 'join':
      if (!order.side) return Promise.reject(new Error('Choose a side first.'));
      return game.joinBattle(order.battle.id, { armyId, side: order.side });
  }
}

/** What an own army is doing, in one word, for lists and the colour that goes with it. */
export function armyActivity(
  army: Army,
  now: number,
): { label: string; tone: 'calm' | 'busy' | 'danger' } {
  const moving = isMoving(legOf(army), now);
  if (army.battleId) return { label: moving ? 'Retreating' : 'In battle', tone: 'danger' };
  if (army.attackingBuildingId) return { label: 'Besieging', tone: 'danger' };
  if (army.bombarding) return { label: 'Bombarding', tone: 'danger' };
  if (army.pursuingArmyId) return { label: 'Pursuing', tone: 'busy' };
  if (army.raidingConvoyId) return { label: 'Raiding', tone: 'busy' };
  if (army.escortingConvoyId) return { label: 'Escorting', tone: 'busy' };
  if (army.joiningBattleId) return { label: 'Joining a battle', tone: 'busy' };
  if (moving) return { label: 'Marching', tone: 'busy' };
  return { label: 'Standing', tone: 'calm' };
}
