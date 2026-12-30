import type { GameClock } from '@vanguard/game-engine';
import { formatDuration } from '../game/format';
import { builderStatus, MAX_PROJECTS } from '../game/projects';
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
  const { busy, waiting, wait } = builderStatus(game.ownBuildings, now);
  return (
    <p className="muted">
      {busy} of {MAX_PROJECTS} builders at work
      {waiting > 0 && `, ${waiting} ${waiting === 1 ? 'project' : 'projects'} waiting`}.
      {wait > 0 && ` A new project would start in ${formatDuration(wait)}.`}
    </p>
  );
}
