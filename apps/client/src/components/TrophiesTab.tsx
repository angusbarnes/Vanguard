import { formatTile, tileOf } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatGameTime } from '../game/format';
import type { Trophy } from '../game/trophies';
import { AssetIcon } from './Assets';

/** What the player has won in battle, each with its story. */
export function TrophiesTab({
  trophies,
  onShowBattle,
}: {
  trophies: readonly Trophy[];
  onShowBattle: (id: string) => void;
}) {
  if (trophies.length === 0) {
    return <p className="muted">No trophies yet. Every battle you win brings you one.</p>;
  }
  return (
    <ul className="trophy-list">
      {trophies.map((t) => (
        <li key={t.instanceId}>
          <AssetIcon id={t.assetId} size={48} />
          <div>
            <strong>{t.battleName}</strong>
            <div className="muted" title={definitions.trophies.get(t.assetId)?.description}>
              {assetName(t.assetId)}, won at {formatTile(tileOf(t.location))} on{' '}
              {formatGameTime(t.wonAt)}
            </div>
            <p>{t.summary}</p>
            <button type="button" className="link" onClick={() => onShowBattle(t.battleId)}>
              Battle record
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
