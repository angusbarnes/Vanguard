import { formatDuration } from '../game/format';
import { useNow } from '../state/play';
import { Meter } from '../ui/controls';

/** A labelled bar for something that runs from one moment in game time to another. */
export function Timed({
  label,
  startedAt,
  completesAt,
  stoppedAt = null,
}: {
  label: string;
  startedAt: string;
  completesAt: string;
  /** Set while it stands still (game time, ms). */
  stoppedAt?: number | null;
}) {
  const time = useNow();
  const now = stoppedAt ?? time;
  const start = Date.parse(startedAt);
  const end = Date.parse(completesAt);
  // Construction and repairs may have to wait for a builder first.
  const text =
    start > now
      ? `waits for a builder, ${formatDuration(start - now)}`
      : now < end
        ? `${formatDuration(end - now)}${stoppedAt === null ? '' : ', paused'}`
        : 'finishing…';
  return (
    <div className="timed">
      <div className="timed-label">
        <span>{label}</span>
        <span className="number">{text}</span>
      </div>
      <Meter
        label={label}
        value={(now - start) / Math.max(1, end - start)}
        tone={stoppedAt === null ? 'info' : 'warn'}
      />
    </div>
  );
}
