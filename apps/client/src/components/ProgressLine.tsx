import type { GameClock } from '@vanguard/game-engine';
import { formatDuration } from '../game/format';
import { useGameTime } from '../state/useGameTime';

/** A labelled bar for something that runs from one moment in game time to another. */
export function ProgressLine({
  label,
  startedAt,
  completesAt,
  clock,
}: {
  label: string;
  startedAt: string;
  completesAt: string;
  clock: GameClock;
}) {
  const now = useGameTime(clock);
  const start = Date.parse(startedAt);
  const end = Date.parse(completesAt);
  return (
    <div>
      <p>
        {label}: {now < end ? `${formatDuration(end - now)} left` : 'finishing…'}
      </p>
      <progress max={1} value={(now - start) / Math.max(1, end - start)} />
    </div>
  );
}
