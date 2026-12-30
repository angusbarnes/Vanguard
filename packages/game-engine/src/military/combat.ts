import type { DefinitionRegistry } from '../definitions/registry';

/**
 * One round of battle (spec 14.3, 14.4). Deterministic: no luck is involved,
 * and the same armies always give the same result.
 */

export type UnitCounts = Readonly<Record<string, number>>;

export interface Combatant {
  units: UnitCounts;
  /** Damage each unit type has taken that has not yet cost a whole unit. */
  wounds: UnitCounts;
  /** Retreating armies are hit, but do not hit back. */
  fighting: boolean;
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

/** Both sides strike at once, with the numbers they had before the round. */
export function resolveRound(
  registry: DefinitionRegistry,
  sideA: readonly Combatant[],
  sideB: readonly Combatant[],
): [RoundResult[], RoundResult[]] {
  return [
    takeDamage(registry, sideA, damageBy(registry, sideB)),
    takeDamage(registry, sideB, damageBy(registry, sideA)),
  ];
}

function damageBy(registry: DefinitionRegistry, side: readonly Combatant[]): number {
  let attack = 0;
  for (const { units, fighting } of side) {
    if (!fighting) continue;
    for (const [id, n] of Object.entries(units))
      attack += n * (registry.units.get(id)?.attack ?? 0);
  }
  return attack * registry.config.battle.damageRate;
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
  return side.map(({ units, wounds }) => {
    const result: RoundResult = { losses: {}, wounds: {} };
    for (const [id, n] of Object.entries(units)) {
      const health = healthOf(id);
      const defence = registry.units.get(id)?.defence ?? 0;
      const share = (damage * n * health) / sideHealth;
      const total = (wounds[id] ?? 0) + (share * defenceScale) / (defenceScale + defence);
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
