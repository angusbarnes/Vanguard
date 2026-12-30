import type { BattleNames } from '@vanguard/shared';
import type { DefinitionRegistry } from '../definitions/registry';
import { createRandom, seedFromString } from '../world/random';

/**
 * Everything random about a battle follows from its seed. The result is
 * therefore the same whenever, and however often, it is calculated. Seeds must
 * stay on the server: whoever knows one can predict every round.
 */
const randomFor = (seed: number, purpose: string) =>
  createRandom(seedFromString(`${seed}/${purpose}`));

export const roundLuck = (seed: number, round: number) => randomFor(seed, `round ${round}`);

/** A random name such as "War of Berries" (spec 14.1). */
export function nameBattle(names: BattleNames, seed: number): string {
  const random = randomFor(seed, 'name');
  return pick(names.patterns, random).replace(/\{(\w+)\}/g, (_, list: string) =>
    pick(names.words[list] ?? [], random),
  );
}

/** The kind of trophy the victors of a battle get (spec 14.7). */
export const chooseTrophy = (registry: DefinitionRegistry, seed: number): string =>
  pick([...registry.trophies.keys()], randomFor(seed, 'trophy'));

function pick<T>(options: readonly T[], random: () => number): T {
  const chosen = options[Math.floor(random() * options.length)];
  if (chosen === undefined) throw new Error('Nothing to choose from');
  return chosen;
}
