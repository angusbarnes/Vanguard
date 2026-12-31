import { AssetIcon } from '../components/Assets';
import { formatTile, tileOf } from '../game/armies';
import { assetName, definitions } from '../game/definitions';
import { formatRealTime } from '../game/format';
import { placeName } from '../game/stores';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Empty } from '../ui/controls';

/** What the player has won in battle, each with its story. */
export function TrophiesTab() {
  const { game } = usePlay();
  const { showBattle, ship } = useUi();
  if (game.trophies.length === 0) {
    return <Empty icon="trophy">No trophies yet. Every battle you win brings you one.</Empty>;
  }
  return (
    <ul className="cards">
      {game.trophies.map((t) => {
        const keeper = game.ownBuildings.find((b) => b.id === t.buildingId);
        return (
          <li key={t.instanceId} className="tile-card trophy">
            <span
              className="slot-picture large"
              title={definitions.trophies.get(t.assetId)?.description}
            >
              <AssetIcon id={t.assetId} size={48} />
            </span>
            <div className="line-text">
              <strong>{t.battleName}</strong>
              <span className="muted">
                {assetName(t.assetId)}, won at {formatTile(tileOf(t.location))} on{' '}
                {formatRealTime(game.timeline, t.wonAt)}
              </span>
              <p>{t.summary}</p>
              <span className="muted">
                {keeper ? `Kept in ${placeName(keeper)}` : 'In the main inventory'}
              </span>
              <div className="row">
                <button
                  type="button"
                  className="btn small"
                  onClick={() => showBattle(t.battleId, t.location)}
                >
                  Battle record
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => ship({ from: t.buildingId ?? '', trophyIds: [t.instanceId] })}
                >
                  Ship
                </button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
