import { isWithinRadius, recipesFor, yieldsGoods, type GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding, PublicBuilding } from '@vanguard/shared';
import { contentsNow, estimateStored, totalOf } from '../game/contents';
import {
  assetName,
  buildingDefinition,
  buildingName,
  definitions,
  gradeName,
  researchName,
  resourceName,
} from '../game/definitions';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountList, AssetIcon } from './Assets';
import { JobPanel } from './JobPanel';
import { ProgressLine } from './ProgressLine';
import { UnitTransfer } from './UnitTransfer';

/** A building in the tile inspector: full details for its owner, the public view for others. */
export function BuildingDetails({
  building,
  owned,
  game,
}: {
  building: PublicBuilding;
  owned: OwnedBuilding | undefined;
  game: GameState;
}) {
  const { clock } = game;
  return (
    <>
      <p className="terrain-name amount">
        <AssetIcon id={building.buildingType} size={32} />
        {buildingName(building.buildingType)}
      </p>
      <p className="muted">Owned by {owned ? 'you' : building.ownerName}</p>
      {building.status === 'under_construction' && clock && (
        <ProgressLine
          label="Under construction"
          startedAt={building.constructionStartedAt}
          completesAt={building.constructionCompletesAt}
          clock={clock}
        />
      )}
      {owned?.status === 'active' && clock && (
        <ActiveBuilding building={owned} game={game} clock={clock} />
      )}
    </>
  );
}

/** Each part appears when the building's definition calls for it, whatever its type. */
function ActiveBuilding({
  building,
  game,
  clock,
}: {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}) {
  const definition = buildingDefinition(building.buildingType);
  const collect = () => game.collect(building.id);
  return (
    <>
      {building.production && <Storage building={building} clock={clock} collect={collect} />}
      {definition?.effects && <CapitalRegion capital={building} game={game} />}
      {definition?.research && (
        <p className="muted">
          {definition.research.pointsPerHour} research points per hour.{' '}
          {game.research?.project
            ? `Working on ${researchName(game.research.project.researchId)}.`
            : 'Idle: choose a project in the Research menu.'}
        </p>
      )}
      {recipesFor(definitions, building.buildingType).length > 0 && (
        <JobPanel building={building} game={game} clock={clock} />
      )}
      {!building.production && <Contents building={building} game={game} collect={collect} />}
    </>
  );
}

/** Finished goods and units in a building that does not produce by itself. */
function Contents({
  building,
  game,
  collect,
}: {
  building: OwnedBuilding;
  game: GameState;
  collect: () => Promise<void>;
}) {
  const { busy, error, run } = useCommand();
  // Only production changes with time, and this building has none.
  const { goods, units } = contentsNow(building, 0);
  const garrison = buildingDefinition(building.buildingType)?.garrison ?? false;
  return (
    <>
      {totalOf(goods) > 0 && (
        <>
          <h3>Finished goods</h3>
          <div className="build-footer">
            <AmountList amounts={goods} />
            <button type="button" disabled={busy} onClick={() => run(collect)}>
              Collect
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
        </>
      )}
      {(garrison || totalOf(units) > 0) && <h3>{garrison ? 'Garrison' : 'Finished units'}</h3>}
      {garrison ? (
        <UnitList units={units} />
      ) : (
        totalOf(units) > 0 && <UnitTransfer building={building} units={units} game={game} />
      )}
    </>
  );
}

function UnitList({ units }: { units: Readonly<Record<string, number>> }) {
  if (totalOf(units) === 0) return <p className="muted">No units stationed here.</p>;
  return (
    <ul className="deposit-list">
      {Object.entries(units).map(([id, n]) => (
        <li key={id}>
          <AssetIcon id={id} />
          <span className="deposit-name">{assetName(id)}</span>
          <span className="number">{n.toLocaleString()}</span>
        </li>
      ))}
    </ul>
  );
}

function Storage({
  building,
  clock,
  collect,
}: {
  building: OwnedBuilding;
  clock: GameClock;
  collect: () => Promise<void>;
}) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const p = building.production;
  if (!p) return null;
  const stored = estimateStored(building, now);
  const full = stored >= p.capacity;
  return (
    <div>
      <p>
        <span className="amount">
          <AssetIcon id={p.assetId} /> {resourceName(p.assetId)}, {p.ratePerHour}/hour
        </span>
        {building.deposit && (
          <span className="muted">
            {' '}
            ({gradeName(building.deposit.abundanceGradeId).toLowerCase()} deposit)
          </span>
        )}
      </p>
      <progress max={p.capacity} value={stored} />
      <div className="build-footer">
        <span className={full ? 'form-error' : 'muted'}>
          {stored} / {p.capacity} {full && 'Full, production stopped'}
        </span>
        <button type="button" disabled={busy || stored === 0} onClick={() => run(collect)}>
          Collect
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

function CapitalRegion({ capital, game }: { capital: OwnedBuilding; game: GameState }) {
  const { busy, error, run } = useCommand();
  const radius = buildingDefinition(capital.buildingType)?.effects?.collectionRadius ?? 0;
  const served = game.ownBuildings.filter((b) => {
    const definition = buildingDefinition(b.buildingType);
    return definition && yieldsGoods(definitions, definition) && isWithinRadius(b, capital, radius);
  }).length;
  return (
    <div>
      <p className="muted">
        Collects goods from your buildings within {radius} tiles every game hour, and keeps other
        players from building there.
      </p>
      <div className="build-footer">
        <span>
          {served} {served === 1 ? 'building' : 'buildings'} in range
        </span>
        <button
          type="button"
          disabled={busy || served === 0}
          onClick={() => run(() => game.collectAll(capital.id))}
        >
          Collect all in range
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
