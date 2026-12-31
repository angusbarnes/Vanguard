import type { GameClock } from '@vanguard/game-engine';
import { formatDuration } from '../game/format';
import { populationSummary } from '../game/population';
import { builderStatus } from '../game/projects';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { ProgressLine } from './ProgressLine';

/** Construction or repairs: how far they are, or when a builder will come. */
export function ProjectLine({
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
  const wait = Date.parse(startedAt) - now;
  if (wait <= 0) {
    return (
      <ProgressLine label={label} startedAt={startedAt} completesAt={completesAt} clock={clock} />
    );
  }
  return (
    <p>
      {label}: waiting for a builder, starts in {formatDuration(wait)}
    </p>
  );
}

/** "3 of 5 builders at work", and what that means for the next project. */
export function BuilderStatus({ game, clock }: { game: GameState; clock: GameClock }) {
  const now = useGameTime(clock);
  const { builders, busy, waiting, wait } = builderStatus(game.ownBuildings, now);
  const { houses, people, room, foodPerHour } = populationSummary(game.ownBuildings);
  return (
    <>
      <p className="muted">
        {busy} of {builders} builders at work
        {waiting > 0 && `, ${waiting} ${waiting === 1 ? 'project' : 'projects'} waiting`}.
        {wait > 0 && ` A new project would start in ${formatDuration(wait)}.`}
      </p>
      {houses > 0 && (
        <p className="muted">
          {people} of {room} people housed, eating {foodPerHour} food an hour.
        </p>
      )}
    </>
  );
}
