import type { UnitDefinition, UnitKind } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * Who hits whom, and how hard (spec 14.3, 14.11, 14.12). What an army is made of
 * matters as much as how large it is: each unit fights soft and armoured
 * targets differently, the front line shields the rear, flankers get round it,
 * and the ground, digging in, buildings, stance and supplies change what is
 * dealt and taken. Luck plays a part between equals and none between unequal
 * forces. It comes from outside, so the same armies with the same luck always
 * give the same result.
 *
 * Everything about a battle arrives as plain data, so that tests and the
 * balance tool need no world.
 */

export type UnitCounts = Readonly<Record<string, number>>;

export type Stance = 'assault' | 'standard' | 'hold';

/** How much of what it needs for a round an army has, each from 0 to 1. */
export interface SupplyLevels {
  ammunition: number;
  fuel: number;
  shells: number;
}

/** What surrounds an army when it is hit and when it hits. Anything omitted has no effect. */
export interface Situation {
  /** Id of the terrain it stands on. */
  terrain?: string;
  dugIn?: boolean;
  stance?: Stance;
  /** Percent less damage from a building close by. */
  cover?: number;
  /** Defence bonus of an own capital, in percent: damage is divided by 1 + this. */
  capital?: number;
  supply?: SupplyLevels;
}

export interface Combatant {
  units: UnitCounts;
  /** Damage each unit type has taken that has not yet cost a whole unit. */
  wounds: UnitCounts;
  /** Retreating armies are hit, but do not hit back. */
  fighting: boolean;
  situation?: Situation;
}

export interface RoundResult {
  losses: Record<string, number>;
  wounds: Record<string, number>;
}

export const unitTotal = (units: UnitCounts): number =>
  Object.values(units).reduce((sum, n) => sum + n, 0);

/** `units` less `losses`, without types that are gone. */
export function subtractUnits(units: UnitCounts, losses: UnitCounts): Record<string, number> {
  return Object.fromEntries(
    Object.entries(units)
      .map(([id, n]): [string, number] => [id, n - (losses[id] ?? 0)])
      .filter(([, n]) => n > 0),
  );
}

/** `a` and `b` together. */
export function addUnits(a: UnitCounts, b: UnitCounts): Record<string, number> {
  const sum: Record<string, number> = { ...a };
  for (const [id, n] of Object.entries(b)) sum[id] = (sum[id] ?? 0) + n;
  return sum;
}

/** Guns and other fire of one kind, and how it picks its targets. */
export interface Fire {
  /** How many of them shoot. */
  count: number;
  attack: Readonly<Record<UnitKind, number>>;
  /** Part that goes straight at the rear, if there is one. */
  flank: number;
  /** Part that is not held back by a screen. */
  overhead: number;
  aimsAtArmour: boolean;
  /** Multiplies what it deals. */
  dealt: number;
  /** It comes from an army that is assaulting. */
  assault: boolean;
}

/** One type of unit of one army, as something to shoot at. */
interface Target {
  combatant: number;
  id: string;
  unit: UnitDefinition;
  count: number;
}

const targetsOf = (registry: DefinitionRegistry, side: readonly Combatant[]): Target[] =>
  side.flatMap(({ units }, combatant) =>
    Object.entries(units).flatMap(([id, count]) => {
      const unit = registry.units.get(id);
      return unit && count > 0 ? [{ combatant, id, unit, count }] : [];
    }),
  );

/** What a side's fire is when it fights: one entry per type of unit per army. */
export function fireOf(registry: DefinitionRegistry, side: readonly Combatant[]): Fire[] {
  const { battle } = registry.config;
  return side.flatMap(({ units, fighting, situation = {} }) => {
    if (!fighting) return [];
    return Object.entries(units).flatMap(([id, count]) => {
      const unit = registry.units.get(id);
      return unit && count > 0
        ? [
            {
              count,
              attack: unit.attack,
              flank: unit.flanker ? battle.flankShare : 0,
              overhead: 0,
              aimsAtArmour: unit.aimsAtArmour === true,
              dealt: dealtBy(registry, unit, situation),
              assault: situation.stance === 'assault',
            },
          ]
        : [];
    });
  });
}

/** How much of its attack a unit brings to bear in a situation. */
export function dealtBy(
  registry: DefinitionRegistry,
  unit: UnitDefinition,
  { terrain, dugIn, stance, supply }: Situation,
): number {
  const { battle, supply: rules } = registry.config;
  let dealt = 1;
  if (stance === 'assault') dealt *= 1 + battle.stances.assault.dealtPercent / 100;
  if (stance === 'hold') dealt *= 1 + battle.stances.hold.dealtPercent / 100;
  if (dugIn && unit.dugInAttackPercent) dealt *= 1 + unit.dugInAttackPercent / 100;
  if (unit.kind === 'armoured') {
    const penalty = registry.terrain.get(terrain ?? '')?.battle?.armouredPenaltyPercent ?? 0;
    dealt *= 1 - penalty / 100;
  }
  if (supply) {
    const scale = (floor: number, level: number) => floor + (1 - floor) * level;
    for (const resource of unit.supply.uses) {
      if (resource === 'ammunition') dealt *= scale(rules.withoutAmmunition, supply.ammunition);
      if (resource === 'fuel') dealt *= scale(rules.withoutFuel, supply.fuel);
      // Only the guns that have shells fire.
      if (resource === 'shells') dealt *= supply.shells;
    }
  }
  return dealt;
}

/** The part of incoming damage that reaches units of a kind in a situation; 1 is all of it. */
export function takenBy(
  registry: DefinitionRegistry,
  kind: UnitKind,
  { terrain, dugIn, stance, cover = 0, capital = 0 }: Situation,
  fromAssault: boolean,
): number {
  const { battle } = registry.config;
  const ground = registry.terrain.get(terrain ?? '')?.battle;
  const groundCover = kind === 'soft' ? ground?.softCoverPercent : ground?.armouredCoverPercent;
  let taken = 1 - (groundCover ?? 0) / 100;
  if (dugIn) {
    const broken = fromAssault ? battle.stances.assault.dugInBreak : 0;
    taken *= 1 - (battle.dugIn.takenPercent / 100) * (1 - broken);
  }
  taken *= 1 - cover / 100;
  taken /= 1 + capital / 100;
  if (stance === 'assault') taken *= 1 + battle.stances.assault.takenPercent / 100;
  if (stance === 'hold') taken *= 1 + battle.stances.hold.takenPercent / 100;
  return Math.max(battle.minimumDamage, taken);
}

const isRear = (t: Target) => t.unit.line === 'rear';

/** The weight of a rear unit's share of the fire, given how well its side screens it. */
function rearWeight(registry: DefinitionRegistry, targets: readonly Target[]): number {
  const { frontHealthPerRear, strength } = registry.config.battle.screen;
  let front = 0;
  let rear = 0;
  for (const t of targets) {
    if (isRear(t)) rear += t.count * t.unit.health;
    else front += t.count * t.unit.health;
  }
  return rear === 0 ? 1 : 1 - strength * Math.min(1, front / (frontHealthPerRear * rear));
}

/**
 * How one kind of fire spreads over the enemy: a list of targets with the part
 * of the fire that goes at each. The parts add up to 1.
 */
function aim(
  registry: DefinitionRegistry,
  fire: Fire,
  targets: readonly Target[],
): [Target, number][] {
  const armoured = targets.filter((t) => t.unit.kind === 'armoured');
  const pool = fire.aimsAtArmour && armoured.length > 0 ? armoured : targets;
  const screened = rearWeight(registry, targets);
  const rear = pool.filter(isRear);
  const flank = rear.length > 0 ? fire.flank : 0;
  const spread = (part: number, among: readonly Target[], rearCounts: number) => {
    const weight = (t: Target) =>
      t.count * t.unit.health * (t.unit.drawsFire ?? 1) * (isRear(t) ? rearCounts : 1);
    const total = among.reduce((sum, t) => sum + weight(t), 0);
    return total === 0 ? [] : among.map((t): [Target, number] => [t, (part * weight(t)) / total]);
  };
  return [
    ...spread((1 - flank) * (1 - fire.overhead), pool, screened),
    ...spread((1 - flank) * fire.overhead, pool, 1),
    ...spread(flank, rear, 1),
  ];
}

/**
 * The damage that fire does to each unit type of each army it is aimed at,
 * after cover and defence. Better defence lets less of it through.
 */
export function damageFrom(
  registry: DefinitionRegistry,
  fire: readonly Fire[],
  side: readonly Combatant[],
): Record<string, number>[] {
  const { damageRate, defenceScale } = registry.config.battle;
  const targets = targetsOf(registry, side);
  const damage: Record<string, number>[] = side.map(() => ({}));
  for (const f of fire) {
    for (const [t, part] of aim(registry, f, targets)) {
      const raw = f.count * f.attack[t.unit.kind] * f.dealt * part * damageRate;
      const taken = takenBy(registry, t.unit.kind, side[t.combatant]?.situation ?? {}, f.assault);
      const into = damage[t.combatant]!;
      into[t.id] =
        (into[t.id] ?? 0) + (raw * taken * defenceScale) / (defenceScale + t.unit.defence);
    }
  }
  return damage;
}

/**
 * Turns damage into losses: every whole unit's worth costs one unit. The rest
 * is kept as wounds, or small armies could never hurt each other.
 */
export function applyDamage(
  registry: DefinitionRegistry,
  { units, wounds }: Combatant,
  damage: Readonly<Record<string, number>>,
  /** Multiplies the damage: the luck of the round. */
  fortune = 1,
): RoundResult {
  const result: RoundResult = { losses: {}, wounds: {} };
  for (const [id, n] of Object.entries(units)) {
    const health = registry.units.get(id)?.health ?? 1;
    const total = (wounds[id] ?? 0) + (damage[id] ?? 0) * fortune;
    // A hair's width of rounding must not save a unit.
    const lost = Math.min(n, Math.floor(total / health + 1e-9));
    if (lost > 0) result.losses[id] = lost;
    const left = total - lost * health;
    if (lost < n && left > 1e-9) result.wounds[id] = left;
  }
  return result;
}

/** Both sides strike at once, with the numbers they had before the round. `random` is in [0, 1). */
export function resolveRound(
  registry: DefinitionRegistry,
  sideA: readonly Combatant[],
  sideB: readonly Combatant[],
  random: () => number,
): [RoundResult[], RoundResult[]] {
  const luck = luckBetween(registry, sideA, sideB);
  // Three times a squared random number is 1 on average: many weak rounds, a few heavy blows.
  const fortune = () => 1 + luck * (3 * random() ** 2 - 1);
  const [fortuneA, fortuneB] = [fortune(), fortune()];
  const onA = damageFrom(registry, fireOf(registry, sideB), sideA);
  const onB = damageFrom(registry, fireOf(registry, sideA), sideB);
  return [
    sideA.map((c, i) => applyDamage(registry, c, onA[i]!, fortuneB)),
    sideB.map((c, i) => applyDamage(registry, c, onB[i]!, fortuneA)),
  ];
}

/**
 * How much luck matters, from `luck.max` between equals down to 0 where the
 * weaker side has only `luck.vanishesAt` of the other's strength.
 */
export function luckBetween(
  registry: DefinitionRegistry,
  sideA: readonly Combatant[],
  sideB: readonly Combatant[],
): number {
  const { max, vanishesAt } = registry.config.battle.luck;
  const [weaker = 0, stronger = 0] = [
    strengthOf(registry, sideA, sideB),
    strengthOf(registry, sideB, sideA),
  ].sort((a, b) => a - b);
  if (stronger === 0) return 0;
  return max * Math.max(0, (weaker / stronger - vanishesAt) / (1 - vanishesAt));
}

/**
 * Fighting strength of a side against a particular enemy: what it deals to
 * that enemy's mix of units, and how long it lasts. Between armies of one unit
 * type it is in proportion to their size.
 */
export function strengthOf(
  registry: DefinitionRegistry,
  side: readonly Combatant[],
  enemy: readonly Combatant[],
): number {
  const { defenceScale } = registry.config.battle;
  const targets = targetsOf(registry, enemy);
  let attack = 0;
  for (const f of fireOf(registry, side)) {
    for (const [t, part] of aim(registry, f, targets)) {
      attack += f.count * f.attack[t.unit.kind] * f.dealt * part;
    }
  }
  let endurance = 0;
  for (const { units, situation = {} } of side) {
    for (const [id, n] of Object.entries(units)) {
      const unit = registry.units.get(id);
      if (!unit) continue;
      const toughness = (n * unit.health * (defenceScale + unit.defence)) / defenceScale;
      endurance += toughness / takenBy(registry, unit.kind, situation, false);
    }
  }
  return Math.sqrt(attack * endurance);
}

const flankersIn = (registry: DefinitionRegistry, units: UnitCounts): number =>
  Object.entries(units).reduce(
    (sum, [id, n]) => sum + (registry.units.get(id)?.flanker ? n : 0),
    0,
  );

/**
 * The part of an army left behind when it breaks away, in percent. Flankers
 * hunt down those who flee; flankers of one's own hold them off.
 */
export function retreatPercent(
  registry: DefinitionRegistry,
  retreating: UnitCounts,
  enemy: UnitCounts,
  stance: Stance = 'standard',
): number {
  const { retreatLossPercent, flankedRetreat, stances } = registry.config.battle;
  const hunters = flankersIn(registry, enemy);
  let percent = retreatLossPercent;
  if (hunters > 0 && hunters * flankedRetreat.flankerPer >= unitTotal(retreating)) {
    percent += flankedRetreat.percent;
  }
  if (hunters > 0 && flankersIn(registry, retreating) >= hunters) {
    percent *= flankedRetreat.screenedFactor;
  }
  if (stance === 'hold') percent *= stances.hold.retreatLossFactor;
  return Math.min(100, percent);
}

/**
 * Units left behind when breaking away (spec 15.1): `percent` of them, rounded
 * up, but never the last one. Spread over the types by largest remainder.
 */
export function retreatLosses(units: UnitCounts, percent: number): Record<string, number> {
  const total = unitTotal(units);
  const target = Math.min(total - 1, Math.ceil((total * percent) / 100 - 1e-9));
  if (target <= 0) return {};
  const shares = Object.entries(units).map(([id, n]) => {
    const exact = (target * n) / total;
    return { id, whole: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let missing = target - shares.reduce((sum, s) => sum + s.whole, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest || (a.id < b.id ? -1 : 1))) {
    if (missing-- <= 0) break;
    share.whole++;
  }
  return Object.fromEntries(shares.filter((s) => s.whole > 0).map((s) => [s.id, s.whole]));
}

/**
 * Wounds that are left after healing, which takes away the same amount every
 * moment until none are left. Those of unit types that are gone are forgotten.
 */
export function healedWounds(
  registry: DefinitionRegistry,
  units: UnitCounts,
  wounds: UnitCounts,
  /** Game time, ms, at which they were as given. */
  since: number,
  at: number,
): Record<string, number> {
  const healMs = registry.config.battle.woundHealMinutes * 60_000;
  const left = Math.max(0, 1 - Math.max(0, at - since) / healMs);
  return Object.fromEntries(
    Object.entries(wounds)
      .filter(([id]) => (units[id] ?? 0) > 0)
      .map(([id, damage]): [string, number] => [id, damage * left])
      .filter(([, damage]) => damage > 1e-9),
  );
}
