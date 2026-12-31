import { recipesFor, type GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { contentsNow, formatHealth, isStopped, totalOf } from '../game/contents';
import {
  buildingDefinition,
  buildingName,
  definitions,
  researchName,
  resourceName,
} from '../game/definitions';
import { formatAmounts, formatDuration } from '../game/format';
import { isWarehouse } from '../game/stores';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { BuildingLink } from './BuildingLink';
import { BuilderStatus } from './Projects';

/** Every building the player owns, what it is doing, and what can be collected. */
export function BuildingsTab({
  game,
  clock,
  onShowTile,
}: {
  game: GameState;
  clock: GameClock;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  if (game.ownBuildings.length === 0) {
    return (
      <p className="muted">
        You have no buildings yet. Select a tile on the map to found your capital; the first one is
        free.
      </p>
    );
  }
  const order = [...definitions.buildings.keys()];
  const sorted = [...game.ownBuildings].sort(
    (a, b) =>
      order.indexOf(a.buildingType) - order.indexOf(b.buildingType) || a.y - b.y || a.x - b.x,
  );
  return (
    <>
      <BuilderStatus game={game} clock={clock} />
      {error && <p className="form-error">{error}</p>}
      <table className="data-table">
        <thead>
          <tr>
            <th>Building</th>
            <th>Activity</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((b) => {
            // What is in a warehouse is where it should be.
            const goods =
              b.status === 'active' && !isWarehouse(b) ? totalOf(contentsNow(b, now).goods) : 0;
            const { text, attention } = b.damagedAt ? damage(b, now) : activity(b, game, now);
            return (
              <tr key={b.id}>
                <td>
                  <BuildingLink building={b} onShowTile={onShowTile} />
                </td>
                <td className={attention ? 'warn' : undefined}>{text}</td>
                <td>
                  {goods > 0 && (
                    <button
                      type="button"
                      className="small"
                      disabled={busy}
                      aria-label={`Collect from ${buildingName(b.buildingType)} at (${b.x}, ${b.y})`}
                      onClick={() => run(() => game.collect(b.id))}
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
    </>
  );
}

const damage = (b: OwnedBuilding, now: number) => {
  const health = `Damaged (${formatHealth(b)})`;
  return b.repairStartedAt && b.repairCompletesAt
    ? { text: `${health}. Repairs: ${progress(b.repairStartedAt, b.repairCompletesAt, now)}` }
    : { text: `${health}${isStopped(b) ? ', needs repair' : ''}`, attention: true };
};

const left = (iso: string, now: number) => {
  const ms = Date.parse(iso) - now;
  return ms > 0 ? `${formatDuration(ms)} left` : 'finishing…';
};

/** Of a project, which may still have to wait for a builder. */
const progress = (startedAt: string, completesAt: string, now: number) => {
  const wait = Date.parse(startedAt) - now;
  return wait > 0 ? `starts in ${formatDuration(wait)}` : left(completesAt, now);
};

/** What a building is doing; `attention` marks one that is standing still. */
function activity(
  b: OwnedBuilding,
  game: GameState,
  now: number,
): { text: string; attention?: boolean } {
  if (b.status === 'under_construction') {
    return {
      text: `Building: ${progress(b.constructionStartedAt, b.constructionCompletesAt, now)}`,
    };
  }
  const { goods, units } = contentsNow(b, now);
  const p = b.production;
  if (p) {
    const stored = goods[p.assetId] ?? 0;
    const text = `${stored} / ${p.capacity} ${resourceName(p.assetId).toLowerCase()}`;
    return { text, attention: stored >= p.capacity };
  }
  const definition = buildingDefinition(b.buildingType);
  if (definition?.storage) {
    const { capacity } = definition.storage;
    const used = capacity - (b.freeSpace ?? capacity);
    return {
      text: `${used.toLocaleString()} / ${capacity.toLocaleString()} goods`,
      attention: used >= capacity,
    };
  }
  if (definition?.research) {
    return game.research?.project
      ? { text: `Researching ${researchName(game.research.project.researchId)}` }
      : { text: 'Idle', attention: true };
  }
  const parts: string[] = [];
  const makes = recipesFor(definitions, b.buildingType).length > 0;
  if (b.job) {
    const name = definitions.recipes.get(b.job.recipeId)?.name ?? b.job.recipeId;
    parts.push(`${b.job.quantity} × ${name}, ${left(b.job.completesAt, now)}`);
  } else if (b.continuousRecipeId) {
    const recipe = definitions.recipes.get(b.continuousRecipeId);
    parts.push(`Waiting for ${formatAmounts(recipe?.inputs ?? {})}`);
  } else if (makes) {
    parts.push('Idle');
  }
  const inside = { ...goods, ...units };
  if (totalOf(inside) > 0) parts.push(`Holds ${formatAmounts(inside)}`);
  return { text: parts.join('. '), attention: makes && !b.job };
}
