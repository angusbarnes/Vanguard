import { MINUTE_MS } from '../clock/game-clock';
import type { DefinitionRegistry } from '../definitions/registry';
import type { CompletedResearch } from '../research/research';
import { addUnits, resolveRound, retreatLosses, subtractUnits, unitTotal } from './combat';
import { nameBattle, roundLuck } from './fate';
import { firstContact, interceptLeg, leavesCircleAt } from './encounters';
import {
  armySpeed,
  distanceBetween,
  isMoving,
  positionAt,
  standingAt,
  type MapPoint,
  type MovementLeg,
} from './movement';

/**
 * The military simulation of one world (spec 13 to 15).
 *
 * `advanceMilitary` jumps from one occurrence to the next in the order they
 * happen: armies meeting, joining, leaving, and rounds of battle. Only the
 * state decides what comes next, so it does not matter how often or how late
 * it is called. Everything it needs is passed in, and it reports what happened
 * for the caller to store.
 *
 * To simulate in small time steps one day, for example with path finding,
 * replace the inside of `advanceMilitary`; its callers can stay as they are.
 */

export type SideNumber = 1 | 2;
export type Units = Record<string, number>;

export interface ArmyState {
  id: string;
  ownerId: string;
  units: Units;
  leg: MovementLeg;
  /** The battle it is in, also while retreating from it. */
  battleId: string | null;
  /** It cannot be drawn into a battle before this moment. */
  engageableFrom: number;
  /** The army it is trying to catch. */
  pursuing: string | null;
  /** The battle it was sent to, and on whose side. */
  joining: { battleId: string; side: SideNumber } | null;
  /** Armies that won together leave each other alone until one of them gets an order. */
  victoryBattleId: string | null;
}

export type ParticipantStatus = 'fighting' | 'retreating' | 'retreated' | 'destroyed' | 'survived';

export interface ParticipantState {
  armyId: string;
  ownerId: string;
  side: SideNumber;
  status: ParticipantStatus;
  joinedAt: number;
  leftAt: number | null;
  /** Everything it brought in. What is left is this less the losses. */
  initialUnits: Units;
  losses: Units;
  wounds: Units;
}

export interface BattleState {
  id: string;
  name: string;
  /** Decides everything random about it. Players must never see it. */
  seed: number;
  location: MapPoint;
  startedAt: number;
  completedAt: number | null;
  /** Null when completed. */
  nextRoundAt: number | null;
  /** Rounds fought so far. */
  round: number;
  /** Null while it lasts, and when nobody was left. */
  winner: SideNumber | null;
  participants: ParticipantState[];
}

export interface MilitaryState {
  armies: Map<string, ArmyState>;
  /** Battles in progress, and those completed since the state was loaded. */
  battles: Map<string, BattleState>;
  /** Completed research by player, for army speed. */
  research: ReadonlyMap<string, readonly CompletedResearch[]>;
  /** Ids of what changed, for the caller to store. */
  changedArmies: Set<string>;
  changedBattles: Set<string>;
}

export type MilitaryOccurrence = { battleId: string; at: number } & (
  | { type: 'battle_started'; armyIds: [string, string] }
  | { type: 'army_joined'; armyId: string }
  | {
      type: 'round_fought';
      round: number;
      /** Units lost, by army. */
      losses: Record<string, Units>;
      /** Units left on each side. */
      sizes: [number, number];
    }
  | { type: 'army_retreated'; armyId: string; losses: Units }
  | { type: 'army_destroyed'; armyId: string }
  | { type: 'battle_ended'; winner: SideNumber | null }
);

export interface SimulationContext {
  registry: DefinitionRegistry;
  /** Makes ids for new battles. */
  newId: () => string;
  /** Makes their seeds: whole numbers from 0 up to 2^32. */
  newSeed: () => number;
}

export const isInBattle = (p: ParticipantState): boolean =>
  p.status === 'fighting' || p.status === 'retreating';

export const otherSide = (side: SideNumber): SideNumber => (side === 1 ? 2 : 1);

/** Carries out everything that is due up to and including `until`, in order. */
export function advanceMilitary(
  ctx: SimulationContext,
  state: MilitaryState,
  until: number,
): MilitaryOccurrence[] {
  const log: MilitaryOccurrence[] = [];
  for (;;) {
    const next = findNext(ctx, state);
    if (!next || next.at > until) return log;
    next.apply(log);
  }
}

/** When something happens next if nobody gives another order. */
export const nextMilitaryMoment = (ctx: SimulationContext, state: MilitaryState): number | null =>
  findNext(ctx, state)?.at ?? null;

/**
 * Gives an army a new course, which in a battle means retreating, or standing
 * to fight again. Armies in pursuit of this one adjust.
 */
export function changeCourse(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  now: number,
  order: { leg: MovementLeg } & Partial<Pick<ArmyState, 'pursuing' | 'joining'>>,
): void {
  partFromAllies(ctx, army, now);
  const battle = army.battleId && state.battles.get(army.battleId);
  const participant = battle && battle.participants.find((p) => p.armyId === army.id);
  if (participant) {
    participant.status = isMoving(order.leg, now) ? 'retreating' : 'fighting';
    state.changedBattles.add(battle.id);
  }
  army.leg = order.leg;
  army.pursuing = order.pursuing ?? null;
  army.joining = order.joining ?? null;
  state.changedArmies.add(army.id);
  adjustPursuers(ctx, state, army, now);
}

/** Winners who leave their allies get time to walk away before they are rivals again. */
function partFromAllies(ctx: SimulationContext, army: ArmyState, now: number): void {
  if (army.victoryBattleId === null) return;
  army.victoryBattleId = null;
  army.engageableFrom = Math.max(army.engageableFrom, now + truce(ctx));
}

/** Sends an army to meet another one, wherever that will be. */
export function pursue(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: ArmyState,
  now: number,
): void {
  partFromAllies(ctx, army, now); // First, because it decides when they can meet.
  changeCourse(ctx, state, army, now, {
    leg: pursuitLeg(ctx, state, army, target, now),
    pursuing: target.id,
  });
}

/** Takes an army out of the world: destroyed, or emptied by its owner. */
export function removeArmy(state: MilitaryState, armyId: string): void {
  state.armies.delete(armyId);
  state.changedArmies.add(armyId);
  for (const other of state.armies.values()) {
    if (other.pursuing !== armyId) continue;
    other.pursuing = null; // It finishes its walk.
    state.changedArmies.add(other.id);
  }
}

// --- What happens next ---

interface Upcoming {
  at: number;
  /** Decides between things that happen at the same moment. */
  rank: number;
  key: string;
  apply: (log: MilitaryOccurrence[]) => void;
}

/** Leaving comes before arriving, and arriving before the round, so newcomers fight in it. */
const RANK = { leave: 0, join: 1, meet: 2, round: 3 } as const;

function findNext(ctx: SimulationContext, state: MilitaryState): Upcoming | null {
  const { engagementRadius } = ctx.registry.config.battle;
  let next: Upcoming | null = null;
  const consider = (
    at: number | null,
    rank: number,
    key: string,
    apply: (at: number, log: MilitaryOccurrence[]) => void,
  ) => {
    if (at === null) return;
    const sooner =
      !next ||
      at < next.at ||
      (at === next.at && (rank < next.rank || (rank === next.rank && key < next.key)));
    if (sooner) next = { at, rank, key, apply: (log) => apply(at, log) };
  };

  const active = [...state.battles.values()].filter((b) => b.completedAt === null);
  const free = [...state.armies.values()].filter((a) => a.battleId === null);

  for (const battle of active) {
    consider(battle.nextRoundAt, RANK.round, battle.id, (at, log) =>
      fightRound(ctx, state, battle, at, log),
    );
    for (const p of battle.participants) {
      const army = p.status === 'retreating' && state.armies.get(p.armyId);
      if (!army) continue;
      consider(
        leavesCircleAt(army.leg, battle.location, engagementRadius),
        RANK.leave,
        p.armyId,
        (at, log) => leaveBattle(ctx, state, battle, p, army, at, log),
      );
    }
    for (const army of free) {
      const from = Math.max(army.leg.departureAt, army.engageableFrom, battle.startedAt);
      consider(
        firstContact(
          army.leg,
          standingAt(battle.location, battle.startedAt),
          engagementRadius,
          from,
        ),
        RANK.join,
        army.id,
        (at, log) => joinBattle(ctx, state, battle, army, at, log),
      );
    }
  }

  free.forEach((a, i) => {
    for (const b of free.slice(i + 1)) {
      if (!areHostile(a, b)) continue;
      const from = Math.max(
        a.leg.departureAt,
        b.leg.departureAt,
        a.engageableFrom,
        b.engageableFrom,
      );
      consider(
        firstContact(a.leg, b.leg, engagementRadius, from),
        RANK.meet,
        a.id < b.id ? `${a.id}${b.id}` : `${b.id}${a.id}`,
        (at, log) => startBattle(ctx, state, a, b, at, log),
      );
    }
  });
  return next;
}

const areHostile = (a: ArmyState, b: ArmyState): boolean =>
  a.ownerId !== b.ownerId &&
  (a.victoryBattleId === null || a.victoryBattleId !== b.victoryBattleId);

// --- What it does ---

const truce = (ctx: SimulationContext) => ctx.registry.config.battle.truceMinutes * MINUTE_MS;

function startBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  a: ArmyState,
  b: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  // Whoever has been on the spot for longer is side 1.
  const [first, second] =
    a.leg.departureAt < b.leg.departureAt ||
    (a.leg.departureAt === b.leg.departureAt && a.id < b.id)
      ? [a, b]
      : [b, a];
  const p = positionAt(a.leg, at);
  const q = positionAt(b.leg, at);
  const seed = ctx.newSeed();
  const battle: BattleState = {
    id: ctx.newId(),
    name: nameBattle(ctx.registry.battleNames, seed),
    seed,
    location: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 },
    startedAt: at,
    completedAt: null,
    nextRoundAt: at + ctx.registry.config.battle.roundMinutes * MINUTE_MS,
    round: 0,
    winner: null,
    participants: [],
  };
  state.battles.set(battle.id, battle);
  enter(ctx, state, battle, first, 1, at);
  enter(ctx, state, battle, second, 2, at);
  log.push({ type: 'battle_started', battleId: battle.id, at, armyIds: [first.id, second.id] });
}

function joinBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  enter(ctx, state, battle, army, sideFor(state, battle, army, at), at);
  log.push({ type: 'army_joined', battleId: battle.id, at, armyId: army.id });
}

/** Whose side an arriving army takes (spec 13.4). */
function sideFor(
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  at: number,
): SideNumber {
  const kin = battle.participants.find((p) => p.ownerId === army.ownerId);
  if (kin) return kin.side;
  if (army.joining?.battleId === battle.id) return army.joining.side;
  const prey = battle.participants.find((p) => p.armyId === army.pursuing);
  if (prey) return otherSide(prey.side);

  const position = positionAt(army.leg, at);
  let nearest: { side: SideNumber; distance: number } | null = null;
  for (const p of battle.participants) {
    const other = isInBattle(p) && state.armies.get(p.armyId);
    if (!other) continue;
    const distance = distanceBetween(position, positionAt(other.leg, at));
    if (!nearest || distance < nearest.distance) nearest = { side: p.side, distance };
  }
  return nearest ? otherSide(nearest.side) : 1;
}

function enter(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  army: ArmyState,
  side: SideNumber,
  at: number,
): void {
  changeCourse(ctx, state, army, at, { leg: standingAt(positionAt(army.leg, at), at) });
  army.battleId = battle.id;
  const entry = { side, status: 'fighting' as const, joinedAt: at, leftAt: null, wounds: {} };
  const earlier = battle.participants.find((p) => p.armyId === army.id);
  if (earlier) {
    // Back after a retreat, perhaps with fresh troops.
    Object.assign(earlier, entry, { initialUnits: addUnits(army.units, earlier.losses) });
  } else {
    battle.participants.push({
      ...entry,
      armyId: army.id,
      ownerId: army.ownerId,
      initialUnits: { ...army.units },
      losses: {},
    });
  }
  state.changedBattles.add(battle.id);
}

function fightRound(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const line = (side: SideNumber) =>
    battle.participants.flatMap((p) => {
      const army = p.side === side && isInBattle(p) && state.armies.get(p.armyId);
      return army ? [{ p, army }] : [];
    });
  type Line = ReturnType<typeof line>;
  const combatants = (side: Line) =>
    side.map(({ p, army }) => ({
      units: army.units,
      wounds: p.wounds,
      fighting: p.status === 'fighting',
    }));
  const sideSize = (side: Line) => side.reduce((n, { army }) => n + unitTotal(army.units), 0);
  const [one, two] = [line(1), line(2)];
  const [resultsOne, resultsTwo] = resolveRound(
    ctx.registry,
    combatants(one),
    combatants(two),
    roundLuck(battle.seed, battle.round),
  );

  const losses: Record<string, Units> = {};
  const destroyed: string[] = [];
  const results = [...resultsOne, ...resultsTwo];
  [...one, ...two].forEach(({ p, army }, i) => {
    const result = results[i];
    if (!result) return;
    p.wounds = result.wounds;
    if (unitTotal(result.losses) === 0) return;
    losses[army.id] = result.losses;
    loseUnits(state, p, army, result.losses);
    if (unitTotal(army.units) > 0) return;
    p.status = 'destroyed';
    p.leftAt = at;
    destroyed.push(army.id);
    removeArmy(state, army.id);
  });
  battle.round++;
  battle.nextRoundAt = at + ctx.registry.config.battle.roundMinutes * MINUTE_MS;
  state.changedBattles.add(battle.id);
  log.push({
    type: 'round_fought',
    battleId: battle.id,
    at,
    round: battle.round,
    losses,
    sizes: [sideSize(one), sideSize(two)],
  });
  for (const armyId of destroyed) {
    log.push({ type: 'army_destroyed', battleId: battle.id, at, armyId });
  }
  endIfDecided(ctx, state, battle, at, log);
}

/** A retreating army gets away, at a price, and cannot be caught again at once. */
function leaveBattle(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  p: ParticipantState,
  army: ArmyState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const losses = retreatLosses(army.units, ctx.registry.config.battle.retreatLossPercent);
  loseUnits(state, p, army, losses);
  p.status = 'retreated';
  p.leftAt = at;
  army.battleId = null;
  army.engageableFrom = at + truce(ctx);
  state.changedBattles.add(battle.id);
  adjustPursuers(ctx, state, army, at);
  log.push({ type: 'army_retreated', battleId: battle.id, at, armyId: army.id, losses });
  endIfDecided(ctx, state, battle, at, log);
}

function loseUnits(state: MilitaryState, p: ParticipantState, army: ArmyState, losses: Units) {
  army.units = subtractUnits(army.units, losses);
  p.losses = addUnits(p.losses, losses);
  state.changedArmies.add(army.id);
}

/** A battle ends when one side, or both, has nobody left in it (spec 14.6). */
function endIfDecided(
  ctx: SimulationContext,
  state: MilitaryState,
  battle: BattleState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const left = battle.participants.filter(isInBattle);
  const winner = left[0]?.side ?? null;
  if (left.some((p) => p.side !== winner)) return;

  battle.completedAt = at;
  battle.nextRoundAt = null;
  battle.winner = winner;
  state.changedBattles.add(battle.id);
  for (const p of left) {
    const army = state.armies.get(p.armyId);
    const wasRetreating = p.status === 'retreating';
    p.status = 'survived';
    p.leftAt = at;
    if (!army) continue;
    army.battleId = null;
    if (wasRetreating) {
      army.engageableFrom = at + truce(ctx); // It keeps walking, away from its allies too.
    } else {
      army.leg = standingAt(positionAt(army.leg, at), at);
      army.engageableFrom = at;
      army.victoryBattleId = battle.id;
    }
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, at);
  }
  log.push({ type: 'battle_ended', battleId: battle.id, at, winner });
}

// --- Pursuit ---

function pursuitLeg(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: ArmyState,
  now: number,
): MovementLeg {
  const speed = armySpeed(ctx.registry, army.units, state.research.get(army.ownerId) ?? [], now);
  return interceptLeg(
    positionAt(army.leg, now),
    speed,
    target.leg,
    now,
    Math.max(army.engageableFrom, target.engageableFrom),
  );
}

/** Armies in pursuit follow every change of course. Each adjusts once, even if they chase in a circle. */
function adjustPursuers(
  ctx: SimulationContext,
  state: MilitaryState,
  target: ArmyState,
  now: number,
  adjusted: Set<string> = new Set([target.id]),
): void {
  for (const army of state.armies.values()) {
    if (army.pursuing !== target.id || adjusted.has(army.id)) continue;
    adjusted.add(army.id);
    army.leg = pursuitLeg(ctx, state, army, target, now);
    state.changedArmies.add(army.id);
    adjustPursuers(ctx, state, army, now, adjusted);
  }
}
