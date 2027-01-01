import type { AssetAmounts, Needs } from '@vanguard/shared';
import { assetName } from '../assets/definitions';
import type { DefinitionRegistry } from '../definitions/registry';

/**
 * Paying for things that can be met by more than one kind of goods, from more
 * than one place (spec 9.7, 8.8).
 */

const TAG_PREFIX = '#';

/** The assets that meet a need, in the order in which they are used up. */
export const assetsMeeting = (registry: DefinitionRegistry, need: string): readonly string[] =>
  need.startsWith(TAG_PREFIX)
    ? (registry.tags.get(need.slice(TAG_PREFIX.length))?.members ?? [])
    : [need];

/** "Eggs", or "Animal feed" for any of several. */
export const needName = (registry: DefinitionRegistry, need: string): string =>
  need.startsWith(TAG_PREFIX)
    ? (registry.tags.get(need.slice(TAG_PREFIX.length))?.name ?? need)
    : assetName(registry, need);

/** Goods in one place that can be used. */
export interface Source {
  /** The account that holds them. */
  accountId: string;
  holds: Readonly<Record<string, number>>;
}

/**
 * Puts the source that holds the most things first, whatever they are. Equal
 * ones stay in the order given.
 */
export function fullestFirst(sources: readonly Source[]): Source[] {
  const total = (s: Source) => Object.values(s.holds).reduce((sum, n) => sum + n, 0);
  return [...sources].sort((a, b) => total(b) - total(a));
}

/**
 * The stores that pay for an order, in the order in which they do (spec 8.8): the
 * one that the player has chosen and no other, or all of them, the fullest first.
 * A chosen store that they no longer have does not count.
 */
export function payingStores(
  stores: readonly Source[],
  chosenAccountId: string | null,
): { stores: Source[]; isChosen: boolean } {
  const chosen = stores.filter((s) => s.accountId === chosenAccountId);
  return chosen.length > 0
    ? { stores: chosen, isChosen: true }
    : { stores: fullestFirst(stores), isChosen: false };
}

export interface Draw {
  /** What to take from each account; accounts that give nothing are left out. */
  taken: Map<string, AssetAmounts>;
  /** What could not be found, by need. Empty if everything was. */
  missing: Record<string, number>;
}

/**
 * Finds what is needed in the sources, which are used in the order given.
 * Needs for one particular asset come before tags, so that `#food` does not
 * take the eggs that are asked for by name.
 */
export function drawFrom(
  registry: DefinitionRegistry,
  needs: Readonly<Needs>,
  sources: readonly Source[],
): Draw {
  const left = sources.map((s) => ({ accountId: s.accountId, holds: { ...s.holds } }));
  const taken = new Map<string, AssetAmounts>();
  const missing: Record<string, number> = {};
  const isTag = (need: string) => Number(need.startsWith(TAG_PREFIX));
  const inOrder = Object.entries(needs).sort(([a], [b]) => isTag(a) - isTag(b));
  for (const [need, amount] of inOrder) {
    let wanted = amount;
    for (const source of left) {
      for (const id of assetsMeeting(registry, need)) {
        const held = source.holds[id] ?? 0;
        const n = Math.min(wanted, held);
        if (n <= 0) continue;
        wanted -= n;
        source.holds[id] = held - n;
        const from = taken.get(source.accountId) ?? {};
        from[id] = (from[id] ?? 0) + n;
        taken.set(source.accountId, from);
      }
    }
    if (wanted > 0) missing[need] = wanted;
  }
  return { taken, missing };
}

/** How much of a need there is in one place. */
export const amountMeeting = (
  registry: DefinitionRegistry,
  need: string,
  holds: Readonly<Record<string, number>>,
): number => assetsMeeting(registry, need).reduce((sum, id) => sum + (holds[id] ?? 0), 0);

/** How many times over the needs can be met, up to `limit`. */
export function timesAffordable(
  registry: DefinitionRegistry,
  needs: Readonly<Needs>,
  holds: Readonly<Record<string, number>>,
  limit: number,
): number {
  const times = (n: number) =>
    Object.fromEntries(Object.entries(needs).map(([id, amount]) => [id, amount * n]));
  const can = (n: number) =>
    Object.keys(drawFrom(registry, times(n), [{ accountId: '', holds }]).missing).length === 0;
  let low = 0;
  let high = limit;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (can(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}
