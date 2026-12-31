import type { ArmyTierDefinition } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { createRandom, pick } from '../world/random';

/**
 * Names of armies (spec 12.3), such as "75th Battalion". A name is plain text
 * that its owner can change. What it says about the size is a word like any
 * other, so names given by players follow the size in the same way.
 */

/** Tries to find a name that no other army of the player has. */
const ATTEMPTS = 100;

export function armyTier(registry: DefinitionRegistry, size: number): ArmyTierDefinition {
  const { armyTiers } = registry;
  const tier = armyTiers.findLast((t) => t.minSize <= size) ?? armyTiers[0];
  if (!tier) throw new Error('There are no army tiers');
  return tier;
}

/** A random name for an army of this size, unlike the ones that are taken if possible. */
export function nameArmy(
  registry: DefinitionRegistry,
  size: number,
  seed: number,
  taken: readonly string[],
): string {
  const random = createRandom(seed);
  const tier = armyTier(registry, size);
  const { words } = registry.armyNames;
  const make = () =>
    pick(tier.patterns, random).replace(/\{(\w+)\}/g, (_, part: string) => {
      if (part === 'tier') return tier.name;
      if (part === 'ordinal') return ordinal(1 + Math.floor(random() * tier.highestOrdinal));
      return pick(words[part] ?? [], random);
    });
  // "Bravo Team" and "Bravo Squad" could become the same when they grow.
  const distinctive = (name: string) =>
    replaceTier(registry, name, () => '')
      .toLowerCase()
      .replace(/^the /, '')
      .trim();
  const used = new Set(taken.map(distinctive));
  let name = make();
  for (let n = 1; n < ATTEMPTS && used.has(distinctive(name)); n++) name = make();
  return name;
}

/** The name of an army after its size has changed: "4th Squad" becomes "4th Platoon". */
export function nameForSize(registry: DefinitionRegistry, name: string, size: number): string {
  const tier = armyTier(registry, size).name;
  return replaceTier(registry, name, (word) =>
    word === word.toLowerCase()
      ? tier.toLowerCase()
      : word === word.toUpperCase()
        ? tier.toUpperCase()
        : tier,
  );
}

/** Replaces the last word that names a tier. Names without one stay as they are. */
function replaceTier(
  registry: DefinitionRegistry,
  name: string,
  replacement: (word: string) => string,
): string {
  const tiers = registry.armyTiers.map((t) => t.name).join('|');
  const last = [...name.matchAll(new RegExp(`\\b(${tiers})\\b`, 'gi'))].at(-1);
  if (!last) return name;
  const [word] = last;
  return name.slice(0, last.index) + replacement(word) + name.slice(last.index + word.length);
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
}
