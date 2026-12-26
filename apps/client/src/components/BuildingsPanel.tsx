import type { GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { buildingName, resourceName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { estimateAvailable } from './BuildingDetails';
import { Panel } from './Panel';

interface BuildingsPanelProps {
  game: GameState;
  onShowTile: (tile: TileCoordinate) => void;
  onClose: () => void;
}

/** Everything the player owns, with collection. */
export function BuildingsPanel({ game, onShowTile, onClose }: BuildingsPanelProps) {
  const { busy, error, run } = useCommand();
  return (
    <Panel title="Your buildings" onClose={onClose}>
      {game.ownBuildings.length === 0 ? (
        <p className="muted">
          You have no buildings yet. Select a tile on the map to found your capital; the first one
          is free.
        </p>
      ) : (
        <>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => run(() => game.collectAll())}
          >
            Collect all
          </button>
          {error && <p className="form-error">{error}</p>}
          {game.clock && (
            <BuildingTable
              buildings={game.ownBuildings}
              clock={game.clock}
              busy={busy}
              onShowTile={onShowTile}
              onCollect={(id) => run(() => game.collect(id))}
            />
          )}
        </>
      )}
    </Panel>
  );
}

function BuildingTable({
  buildings,
  clock,
  busy,
  onShowTile,
  onCollect,
}: {
  buildings: readonly OwnedBuilding[];
  clock: GameClock;
  busy: boolean;
  onShowTile: (tile: TileCoordinate) => void;
  onCollect: (id: string) => void;
}) {
  const now = useGameTime(clock);
  const sorted = [...buildings].sort(
    (a, b) => a.buildingType.localeCompare(b.buildingType) || a.y - b.y || a.x - b.x,
  );
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Building</th>
          <th>Contents</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {sorted.map((b) => {
          const p = b.production;
          const remaining = Date.parse(b.constructionCompletesAt) - now;
          const available = estimateAvailable(b, now);
          return (
            <tr key={b.id}>
              <td>
                <button
                  type="button"
                  className="link"
                  onClick={() => onShowTile({ x: b.x, y: b.y })}
                >
                  {buildingName(b.buildingType)} ({b.x}, {b.y})
                </button>
              </td>
              <td className={p && available >= p.capacity ? 'form-error' : undefined}>
                {b.status === 'under_construction'
                  ? remaining > 0
                    ? `Ready in ${formatDuration(remaining)}`
                    : 'Finishing…'
                  : p && `${available} / ${p.capacity} ${resourceName(p.assetId).toLowerCase()}`}
              </td>
              <td>
                {p && b.status === 'active' && (
                  <button
                    type="button"
                    className="small"
                    disabled={busy || available === 0}
                    onClick={() => onCollect(b.id)}
                  >
                    Collect
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
