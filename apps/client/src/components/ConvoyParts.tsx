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

/** How far it is, and when it arrives. */
export function ConvoyProgress({ convoy }: { convoy: Convoy }) {
  const now = useNow();
  const start = Date.parse(convoy.departureAt);
  const end = Date.parse(convoy.arrivalAt);
  return (
    <div className="timed">
      <div className="timed-label">
        <span>Arrives in</span>
        <span className="number">{end > now ? formatDuration(end - now) : 'a moment'}</span>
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
