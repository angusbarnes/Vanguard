import type { GameClock, Timeline } from '@vanguard/game-engine';
import { updateClock } from '../api/game';
import { formatGameDay } from '../game/format';
import { useCommand } from '../state/useCommand';
import { useGameTime } from '../state/useGameTime';

const SPEEDS = [1, 10, 60, 600, 3600];

/** Day and time of the world. Administrators also get speed and pause controls (until Milestone 9). */
export function GameClockDisplay({
  clock,
  timeline,
  isAdmin,
}: {
  clock: GameClock;
  timeline: Timeline | null;
  isAdmin: boolean;
}) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const worldStart = timeline?.points[0]?.gameTime;
  const { speedMultiplier: speed, paused } = clock;

  return (
    <span className="game-clock" title="Game time">
      {worldStart !== undefined && <time>{formatGameDay(worldStart, now)}</time>}
      {!isAdmin && paused && <span className="badge">Paused</span>}
      {!isAdmin && !paused && speed !== 1 && <span className="badge">{speed}×</span>}
      {isAdmin && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => updateClock({ paused: !paused }))}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <select
            aria-label="Game speed"
            value={speed}
            disabled={busy}
            onChange={(e) => run(() => updateClock({ speedMultiplier: Number(e.target.value) }))}
          >
            {(SPEEDS.includes(speed) ? SPEEDS : [speed, ...SPEEDS]).map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </>
      )}
      {error && <span className="form-error">{error}</span>}
    </span>
  );
}
