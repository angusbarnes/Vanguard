import type { BuildingDefinition } from '@vanguard/shared';
import { DAY_MS } from '../clock/game-clock';
import { addUnits } from '../military/combat';
import { exhibitIncome } from './exhibits';

/**
 * Income of a building in whole units between two moments (spec 8.6).
 *
 * Every amount is counted from `start`, so consecutive periods add up to
 * exactly the daily income, however long or short they are.
 */
export function incomeBetween(
  perDay: Readonly<Record<string, number>>,
  period: { start: number; from: number; until: number },
): Record<string, number> {
  const paidBy = (amount: number, time: number) =>
    Math.floor((amount * Math.max(0, time - period.start)) / DAY_MS);
  return Object.fromEntries(
    Object.entries(perDay)
      .map(([id, n]): [string, number] => [id, paidBy(n, period.until) - paidBy(n, period.from)])
      .filter(([, n]) => n > 0),
  );
}

/** What a building supplies by itself: every day the same, and more for trophies on display. */
export const hasIncome = (definition: BuildingDefinition | undefined): boolean =>
  !!definition?.incomePerDay || !!definition?.exhibits;

/**
 * What a building has earned since it last paid. Null if that is nothing yet: it
 * is still owed, and the next time counts it. But an empty museum has paid, or
 * trophies that come later would earn for this time as well (spec 8.12).
 */
export function incomeDue(
  definition: BuildingDefinition,
  trophies: number,
  period: { start: number; from: number; until: number },
): Record<string, number> | null {
  const perDay = addUnits(definition.incomePerDay ?? {}, exhibitIncome(definition, trophies));
  const earned = incomeBetween(perDay, period);
  return Object.keys(earned).length > 0 || definition.exhibits ? earned : null;
}
