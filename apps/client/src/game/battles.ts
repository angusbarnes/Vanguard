import type { Battle, BattleArmy, BattleSide } from '@vanguard/shared';
import { formatTile, tileOf } from './armies';

export const isPresent = (a: BattleArmy) => a.status === 'fighting' || a.status === 'retreating';

export const armiesOf = (battle: Battle, side: BattleSide) =>
  battle.armies.filter((a) => a.side === side);

/** Units still in the battle on each side. */
export const forceOf = (battle: Battle, side: BattleSide) =>
  armiesOf(battle, side)
    .filter((a) => isPresent(a) || a.status === 'survived')
    .reduce((sum, a) => sum + a.size, 0);

/** The side a player is or was on, if any. */
export const sideOf = (battle: Battle, playerId: string): BattleSide | null =>
  battle.armies.find((a) => a.ownerId === playerId)?.side ?? null;

/** "You and Bob" */
export function sideName(battle: Battle, side: BattleSide, playerId: string): string {
  const names = new Map(armiesOf(battle, side).map((a) => [a.ownerId, a.ownerName]));
  const others = [...names].filter(([id]) => id !== playerId).map(([, name]) => name);
  const all = names.has(playerId) ? ['You', ...others] : others;
  const last = all.pop() ?? '';
  return all.length > 0 ? `${all.join(', ')} and ${last}` : last;
}

export const battleName = (battle: Battle) => `Battle at ${formatTile(tileOf(battle.location))}`;

export function battleOutcome(battle: Battle, playerId: string): string {
  if (!battle.completedAt) return 'In progress';
  if (!battle.winner) return 'Nobody survived';
  const mine = sideOf(battle, playerId);
  if (!mine) return `Won by ${sideName(battle, battle.winner, playerId)}`;
  return battle.winner === mine ? 'Won' : 'Lost';
}
