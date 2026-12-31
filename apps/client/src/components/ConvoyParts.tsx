import type { GameClock } from '@vanguard/game-engine';
import type { Convoy } from '@vanguard/shared';
import { formatTile, tileOf } from '../game/armies';
import { CONVOY_FRAME } from '../game/assets/manifest';
import { playerColour } from '../game/colours';
import { formatDuration } from '../game/format';
import { placeName } from '../game/stores';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountList, AssetIcon } from './Assets';

export const ConvoyIcon = ({ convoy, size }: { convoy: Convoy; size: number }) => (
  <AssetIcon id={CONVOY_FRAME} size={size} colour={playerColour(convoy.ownerColour)} />
);

const KIND: Record<NonNullable<Convoy['kind']>, string> = {
  transfer: 'Convoy',
  trade: 'Trade delivery',
  plunder: 'Plunder',
};
export const convoyTitle = (convoy: Convoy): string =>
  convoy.kind ? KIND[convoy.kind] : `Convoy of ${convoy.ownerName}`;

/** "To North depot (4, 5), 1h 20m left" */
export function ConvoyStatus({
  convoy,
  game,
  clock,
}: {
  convoy: Convoy;
  game: GameState;
  clock: GameClock;
}) {
  const left = Date.parse(convoy.arrivalAt) - useGameTime(clock);
  const store = game.ownBuildings.find((b) => b.id === convoy.toBuildingId);
  return (
    <>
      To {store ? placeName(store) : formatTile(tileOf(convoy.destination))},{' '}
      {left > 0 ? `${formatDuration(left)} left` : 'arriving…'}
    </>
  );
}

/** What it carries, if the player may know. */
export function ConvoyLoad({ convoy }: { convoy: Convoy }) {
  if (!convoy.goods) return <>{convoy.size.toLocaleString()} goods</>;
  const n = convoy.trophies?.length ?? 0;
  return (
    <>
      <AmountList amounts={convoy.goods} />
      {n > 0 && ` ${n} ${n === 1 ? 'trophy' : 'trophies'}`}
    </>
  );
}
