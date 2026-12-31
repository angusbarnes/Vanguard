import type { Timeline } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { formatTile, tileOf } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatRealTime } from '../game/format';
import { placeName } from '../game/stores';
import type { Trophy } from '../game/trophies';
import { AssetIcon } from './Assets';

/** What the player has won in battle, each with its story. */
export function TrophiesTab({
  trophies,
  timeline,
  buildings,
  onShowBattle,
}: {
  trophies: readonly Trophy[];
  timeline: Timeline | null;
  /** The player's own. */
  buildings: readonly OwnedBuilding[];
  onShowBattle: (id: string) => void;
}) {
  if (trophies.length === 0) {
    return <p className="muted">No trophies yet. Every battle you win brings you one.</p>;
  }
  const keeper = (t: Trophy) => buildings.find((b) => b.id === t.buildingId);
  return (
    <ul className="trophy-list">
      {trophies.map((t) => (
        <li key={t.instanceId}>
          <AssetIcon id={t.assetId} size={48} />
          <div>
            <strong>{t.battleName}</strong>
            <div className="muted" title={definitions.trophies.get(t.assetId)?.description}>
              {assetName(t.assetId)}, won at {formatTile(tileOf(t.location))} on{' '}
              {formatRealTime(timeline, t.wonAt)}
            </div>
            <p>{t.summary}</p>
            <KeptIn building={keeper(t)} />
            <button type="button" className="link" onClick={() => onShowBattle(t.battleId)}>
              Battle record
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

const KeptIn = ({ building }: { building: OwnedBuilding | undefined }) =>
  building ? <p className="muted">Kept in {placeName(building)}</p> : null;
