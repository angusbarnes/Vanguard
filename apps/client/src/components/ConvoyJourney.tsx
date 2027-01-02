import type { OwnedBuilding } from '@vanguard/shared';
import { formatTile, tileOf } from '../game/armies';
import { formatDuration } from '../game/format';
import { convoyTime } from '../game/stores';
import { useNow, usePlay } from '../state/play';
import { useConvoyRoute } from '../state/useConvoyRoute';

/**
 * How long a convoy would be on the road, by the way over land that it would
 * take, and a warning where there is none (spec 12.8).
 */
export function ConvoyJourney({
  from,
  to,
  children,
}: {
  from: OwnedBuilding;
  to: OwnedBuilding;
  /** Says what comes of the time on the road. */
  children: (time: string) => React.ReactNode;
}) {
  const { game } = usePlay();
  const now = useNow();
  const route = useConvoyRoute(from.id, to.id);
  if (!route) return <>Working out the way…</>;
  const end = route.points.at(-1);
  const time = formatDuration(convoyTime(game, from, to, now, route.distance));
  if (route.reaches || !end) return <>{children(time)}</>;
  return (
    <span className="warn">
      There is no way over land to {to.name ?? 'there'}. A convoy would stop at{' '}
      {formatTile(tileOf(end))} and wait, and you cannot call it back.
    </span>
  );
}
