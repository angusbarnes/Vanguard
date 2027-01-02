import type { AssetAmounts, AssetBalances, OwnedBuilding } from '@vanguard/shared';
import { definitions } from './definitions';
import { hasBank } from './trades';

/**
 * Whether everything that is missing for a cost is traded on the market, and the
 * player may buy there (spec 8.8). The server says what it costs, and whether it
 * can be had.
 */
export const canBuyMissing = (
  cost: AssetAmounts,
  purse: AssetBalances,
  ownBuildings: readonly OwnedBuilding[],
): boolean =>
  hasBank(ownBuildings) &&
  Object.entries(cost).every(
    ([id, n]) => (purse[id] ?? 0) >= n || !!definitions.resources.get(id)?.market,
  );
