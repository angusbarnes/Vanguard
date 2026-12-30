import type { DefinitionRegistry } from '../definitions/registry';

/**
 * One round of battle (spec 14.3, 14.4). Luck plays a part between equals and
 * none between unequal forces. It comes from outside, so the same armies with
 * the same luck always give the same result.
 */

export type UnitCounts = Readonly<Record<string, number>>;

export interface Combatant {
  units: UnitCounts;
  /** Damage each unit type has taken that has not yet cost a whole unit. */
  wounds: UnitCounts;
  /** Retreating armies are hit, but do not hit back. */
  fighting: boolean;
  /** Damage taken is divided by this, for example near an own capital (spec 16.6). 1 if omitted. */
  protection?: number;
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

/** Both sides strike at once, with the numbers they had before the round. `random` is in [0, 1). */
export function resolveRound(
  registry: DefinitionRegistry,
  sideA: readonly Combatant[],
  sideB: readonly Combatant[],
  random: () => number,
): [RoundResult[], RoundResult[]] {
  const { damageRate } = registry.config.battle;
  const luck = luckBetween(registry, sideA, sideB);
  // Three times a squared random number is 1 on average: many weak rounds, a few heavy blows.
  const fortune = () => 1 + luck * (3 * random() ** 2 - 1);
  const [fortuneA, fortuneB] = [fortune(), fortune()];
  return [
    takeDamage(registry, sideA, attackOf(registry, sideB) * damageRate * fortuneB),
    takeDamage(registry, sideB, attackOf(registry, sideA) * damageRate * fortuneA),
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
    strengthOf(registry, sideA),
    strengthOf(registry, sideB),
  ].sort((a, b) => a - b);
  if (stronger === 0) return 0;
  return max * Math.max(0, (weaker / stronger - vanishesAt) / (1 - vanishesAt));
}

/**
 * Fighting strength of a side: attack and staying power together. Between
 * armies of the same unit type it is in proportion to their size; it also
 * compares a few tanks with many infantry.
 */
function strengthOf(registry: DefinitionRegistry, side: readonly Combatant[]): number {
  const { defenceScale } = registry.config.battle;
  let endurance = 0;
  for (const { units, protection = 1 } of side) {
    for (const [id, n] of Object.entries(units)) {
      const unit = registry.units.get(id);
      if (!unit) continue;
      endurance += (protection * n * unit.health * (defenceScale + unit.defence)) / defenceScale;
    }
  }
  return Math.sqrt(attackOf(registry, side) * endurance);
}

function attackOf(registry: DefinitionRegistry, side: readonly Combatant[]): number {
  let attack = 0;
  for (const { units, fighting } of side) {
    if (!fighting) continue;
    for (const [id, n] of Object.entries(units))
      attack += n * (registry.units.get(id)?.attack ?? 0);
  }
  return attack;
}

/**
 * Spreads damage over a side in proportion to health. Better defence lets less
 * of it through, and every whole unit's worth of damage costs one unit. The
 * rest is kept as wounds: otherwise small armies could never hurt each other.
 */
function takeDamage(
  registry: DefinitionRegistry,
  side: readonly Combatant[],
  damage: number,
): RoundResult[] {
  const { defenceScale } = registry.config.battle;
  const healthOf = (id: string) => registry.units.get(id)?.health ?? 1;
  let sideHealth = 0;
  for (const { units } of side) {
    for (const [id, n] of Object.entries(units)) sideHealth += n * healthOf(id);
  }
  return side.map(({ units, wounds, protection = 1 }) => {
    const result: RoundResult = { losses: {}, wounds: {} };
    for (const [id, n] of Object.entries(units)) {
      const health = healthOf(id);
      const defence = registry.units.get(id)?.defence ?? 0;
      const share = (damage * n * health) / sideHealth;
      const total =
        (wounds[id] ?? 0) + (share * defenceScale) / (defenceScale + defence) / protection;
      const lost = Math.min(n, Math.floor(total / health));
      if (lost > 0) result.losses[id] = lost;
      if (lost < n) result.wounds[id] = total - lost * health;
    }
    return result;
  });
}

/**
 * Units left behind when breaking away (spec 15.1): `percent` of them, rounded
 * up, but never the last one. Spread over the types by largest remainder.
 */
export function retreatLosses(units: UnitCounts, percent: number): Record<string, number> {
  const total = unitTotal(units);
  const target = Math.min(total - 1, Math.ceil((total * percent) / 100));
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
