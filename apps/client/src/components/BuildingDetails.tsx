import { accrueProduction, isWithinRadius, type GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding, PublicBuilding } from '@vanguard/shared';
import { buildingDefinition, buildingName, gradeName, resourceName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { ResourceDot } from './Assets';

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
  return (
    <>
      <p className="terrain-name">{buildingName(building.buildingType)}</p>
      <p className="muted">Owned by {owned ? 'you' : building.ownerName}</p>
      {building.status === 'under_construction' && game.clock && (
        <ConstructionProgress building={building} clock={game.clock} />
      )}
      {owned?.status === 'active' && owned.production && game.clock && (
        <Storage building={owned} clock={game.clock} collect={() => game.collect(owned.id)} />
      )}
      {owned?.status === 'active' && buildingDefinition(owned.buildingType)?.effects && (
        <CapitalRegion capital={owned} game={game} />
      )}
    </>
  );
}

export function ConstructionProgress({
  building,
  clock,
}: {
  building: PublicBuilding;
  clock: GameClock;
}) {
  const now = useGameTime(clock);
  const start = Date.parse(building.constructionStartedAt);
  const end = Date.parse(building.constructionCompletesAt);
  return (
    <div>
      <p>{now < end ? `Under construction: ${formatDuration(end - now)} left` : 'Finishing…'}</p>
      <progress max={1} value={(now - start) / Math.max(1, end - start)} />
    </div>
  );
}

/** Contents of a production building right now, estimated with the server's own formula. */
export function estimateAvailable(building: OwnedBuilding, now: number): number {
  const p = building.production;
  if (!p?.lastProductionAt) return p?.available ?? 0;
  const lastProductionAt = Date.parse(p.lastProductionAt);
  return p.stored + accrueProduction({ ...p, lastProductionAt, now }).produced;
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
  const available = estimateAvailable(building, now);
  const full = available >= p.capacity;
  return (
    <div>
      <p>
        <ResourceDot id={p.assetId} /> {resourceName(p.assetId)}, {p.ratePerHour}/hour
        {building.deposit && (
          <span className="muted">
            {' '}
            ({gradeName(building.deposit.abundanceGradeId).toLowerCase()} deposit)
          </span>
        )}
      </p>
      <progress max={p.capacity} value={available} />
      <div className="build-footer">
        <span className={full ? 'form-error' : 'muted'}>
          {available} / {p.capacity} {full && 'Full, production stopped'}
        </span>
        <button type="button" disabled={busy || available === 0} onClick={() => run(collect)}>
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
  const served = game.ownBuildings.filter(
    (b) => b.production && isWithinRadius(b, capital, radius),
  ).length;
  return (
    <div>
      <p className="muted">
        Collects from your buildings within {radius} tiles every game hour, and keeps other players
        from building there.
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
