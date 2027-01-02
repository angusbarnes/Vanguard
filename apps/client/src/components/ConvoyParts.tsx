import type { Convoy, OwnedBuilding } from '@vanguard/shared';
import { formatTile, tileOf } from '../game/armies';
import { formatDuration } from '../game/format';
import { placeName } from '../game/stores';
import { useNow } from '../state/play';
import { Meter } from '../ui/controls';
import { AmountList } from './Assets';

const KIND: Record<NonNullable<Convoy['kind']>, string> = {
  transfer: 'Convoy',
  trade: 'Trade delivery',
  plunder: 'Plunder',
};
export const convoyTitle = (convoy: Convoy): string =>
  convoy.kind ? KIND[convoy.kind] : `${convoy.ownerName}'s convoy`;

/** "North depot (4, 5)", or just the tile for the convoys of others. */
export function destinationOf(
  convoy: Convoy,
  { ownBuildings }: { ownBuildings: readonly OwnedBuilding[] },
): string {
  const store = ownBuildings.find((b) => b.id === convoy.toBuildingId);
  return store ? placeName(store) : formatTile(tileOf(convoy.destination));
}

/** What is to be said about its journey, and for how long that still is. */
export function convoyTiming(convoy: Convoy, now: number): { label: string; value: string } {
  const left = Date.parse(convoy.arrivalAt) - now;
  const value = left > 0 ? formatDuration(left) : 'a moment';
  if (!convoy.stranded) return { label: 'Arrives in', value };
  return left > 0
    ? { label: 'No way through. Stops in', value }
    : { label: 'No way through', value: 'Waiting' };
}

/** How far it is, and when it arrives. */
export function ConvoyProgress({ convoy }: { convoy: Convoy }) {
  const now = useNow();
  const start = Date.parse(convoy.departureAt);
  const end = Date.parse(convoy.arrivalAt);
  const { label, value } = convoyTiming(convoy, now);
  return (
    <div className="timed">
      <div className="timed-label">
        <span>{label}</span>
        <span className="number">{value}</span>
      </div>
      <Meter label="Journey" value={(now - start) / Math.max(1, end - start)} tone="info" />
    </div>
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
