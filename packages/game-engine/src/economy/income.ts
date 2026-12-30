import { DAY_MS } from '../clock/game-clock';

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
