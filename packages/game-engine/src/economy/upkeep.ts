/**
 * Buildings that use something up every game hour (spec 7.6). Each pays for the
 * hour to come. Times are game time in ms.
 */
export interface SuppliedTime {
  from: number;
  until: number;
}

/** Whether a building is still supplied when the next hour is due, so that there is no gap. */
export const isStillSupplied = (supplied: SuppliedTime | null, now: number): boolean =>
  supplied !== null && supplied.until >= now;

/** The time that is paid for once a building has got what it needs at `now`. */
export const supplyFor = (
  supplied: SuppliedTime | null,
  now: number,
  durationMs: number,
): SuppliedTime => ({
  from: supplied && isStillSupplied(supplied, now) ? supplied.from : now,
  until: now + durationMs,
});
