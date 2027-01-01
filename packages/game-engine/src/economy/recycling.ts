import type { BuildingDefinition } from '@vanguard/shared';
import { HOUR_MS } from '../clock/game-clock';
import { createRandom, seedFromString } from '../world/random';
import { countOf, fitInto } from './storage';

/**
 * Takes what a recovery centre destroys in some time, and the coins found in it
 * (spec 8.16). The luck follows from the building and the moment alone, so the
 * same hour always gives the same, also when it happens again after a crash.
 */
export function recycle(
  rules: NonNullable<BuildingDefinition['recycles']>,
  goods: Readonly<Record<string, number>>,
  /** Game time in ms: how long it has worked, and until when. */
  { buildingId, at, duration = HOUR_MS }: { buildingId: string; at: number; duration?: number },
): { destroyed: Record<string, number>; coins: number } {
  const destroyed = fitInto(goods, Math.floor((rules.perHour * duration) / HOUR_MS));
  const random = createRandom(seedFromString(`recycling/${buildingId}/${at}`));
  let coins = 0;
  for (let i = countOf(destroyed); i > 0; i--) {
    if (random() * 100 < rules.coinChancePercent) coins++;
  }
  return { destroyed, coins };
}
