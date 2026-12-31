import {
  amountMeeting,
  cropsOf,
  isWithinRadius,
  recipesFor,
  yieldsGoods,
  type GameClock,
} from '@vanguard/game-engine';
import {
  MAX_BUILDING_NAME_LENGTH,
  type OwnedBuilding,
  type PublicBuilding,
} from '@vanguard/shared';
import { contentsNow, estimateStored, isStopped, totalOf } from '../game/contents';
import {
  buildingDefinition,
  buildingName,
  definitions,
  gradeName,
  researchName,
  resourceName,
} from '../game/definitions';
import { formatAmounts } from '../game/format';
import { populationSummary } from '../game/population';
import { suppliesAt } from '../game/stores';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountList, AssetIcon } from './Assets';
import { AttackBuilding, BuildingHealth } from './BuildingHealth';
import { Garrison } from './Garrison';
import { Exhibition, Influences } from './Influences';
import { JobPanel } from './JobPanel';
import { NameForm } from './NameForm';
import { OwnedBy } from './PlayerName';
import { ProjectLine } from './Projects';
import { UnitList } from './UnitList';
import { UnitTransfer } from './UnitTransfer';
import { CapitalConvoys, WarehouseDetails } from './WarehouseDetails';

/** A building in the tile inspector: full details for its owner, the public view for others. */
export function BuildingDetails({
  building,
  owned,
  playerId,
  game,
  onShowArmy,
}: {
  building: PublicBuilding;
  owned: OwnedBuilding | undefined;
  playerId: string;
  game: GameState;
  onShowArmy: (id: string) => void;
}) {
  const { clock } = game;
  const own = building.ownerId === playerId;
  const overheard = own ? undefined : game.intelligence.garrisons[building.id];
  return (
    <>
      <p className="terrain-name amount">
        <AssetIcon id={building.buildingType} size={32} />
        {building.name ?? buildingName(building.buildingType)}
      </p>
      <p className="muted">
        {building.name && `${buildingName(building.buildingType)}. `}
        <OwnedBy item={building} own={own} />
      </p>
      <BuildingHealth building={building} own={own} game={game} onShowArmy={onShowArmy} />
      {building.status === 'under_construction' && clock && (
        <ProjectLine
          label="Under construction"
          startedAt={building.constructionStartedAt}
          completesAt={building.constructionCompletesAt}
          clock={clock}
        />
      )}
      {owned?.status === 'active' && clock && (
        <ActiveBuilding building={owned} game={game} clock={clock} onShowArmy={onShowArmy} />
      )}
      {overheard && (
        <>
          <h3>Inside, as your radio tower hears it</h3>
          <UnitList units={overheard} />
        </>
      )}
      {!own && <AttackBuilding building={building} game={game} />}
    </>
  );
}

/** Each part appears when the building's definition calls for it, whatever its type. */
function ActiveBuilding({
  building,
  game,
  clock,
  onShowArmy,
}: {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
  onShowArmy: (id: string) => void;
}) {
  const definition = buildingDefinition(building.buildingType);
  const collect = () => game.collect(building.id);
  // Goods and units only change with time in buildings that produce.
  const { units } = contentsNow(building, 0);
  return (
    <>
      <Influences building={building} game={game} clock={clock} />
      {building.production && (
        <>
          <CropChoice building={building} game={game} />
          <Storage building={building} clock={clock} collect={collect} />
        </>
      )}
      {definition?.storage && <WarehouseDetails building={building} game={game} clock={clock} />}
      <Exhibition building={building} game={game} />
      {(definition?.effects || definition?.storage || definition?.exhibits) && (
        <>
          <NameForm
            key={building.name}
            current={building.name ?? ''}
            maxLength={MAX_BUILDING_NAME_LENGTH}
            placeholder="Unnamed"
            onSave={(name) => game.nameBuilding(building.id, name)}
          />
        </>
      )}
      {definition?.effects && (
        <>
          <CapitalRegion capital={building} game={game} />
          <CapitalConvoys capital={building} game={game} clock={clock} />
        </>
      )}
      {definition?.housesBuilders && !isStopped(building) && (
        <p className="muted">
          Houses {definition.housesBuilders} more{' '}
          {definition.housesBuilders === 1 ? 'builder' : 'builders'}
          {definition.peopleRequired && `, while ${definition.peopleRequired} people can run it`}.
        </p>
      )}
      {definition?.housing && (
        <Homes building={building} capacity={definition.housing.capacity} game={game} />
      )}
      {definition?.research && !isStopped(building) && (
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
      {!building.production && !definition?.storage && (
        <FinishedGoods building={building} collect={collect} />
      )}
      {definition?.garrison ? (
        <Garrison
          building={building}
          units={units}
          game={game}
          clock={clock}
          onShowArmy={onShowArmy}
        />
      ) : (
        totalOf(units) > 0 && (
          <>
            <h3>{definition?.recovers ? 'Recovered' : 'Finished units'}</h3>
            <UnitTransfer building={building} units={units} game={game} />
          </>
        )
      )}
    </>
  );
}

/** The people in a house, and whether there is food for them. */
function Homes({
  building,
  capacity,
  game,
}: {
  building: OwnedBuilding;
  capacity: number;
  game: GameState;
}) {
  const { people, foodPerHour } = populationSummary(game.ownBuildings);
  const stored = amountMeeting(
    definitions,
    definitions.config.population.eats,
    suppliesAt(game.balances, game.ownBuildings, building),
  );
  return (
    <div>
      <p>
        {building.population} of {capacity} people live here.
      </p>
      <progress max={capacity} value={building.population} />
      <p className="muted">
        Your {people} people eat {foodPerHour} food an hour: anything that counts as food, from
        warehouses that supply this house, your inventory ({stored} in all) and then your farms. Fed
        houses fill up; hungry ones empty.
        {building.damagedAt !== null && ' Nobody moves in while this house is damaged.'}
      </p>
    </div>
  );
}

/** What a farm grows. Whatever has grown already stays. */
function CropChoice({ building, game }: { building: OwnedBuilding; game: GameState }) {
  const { busy, error, run } = useCommand();
  const definition = buildingDefinition(building.buildingType);
  const crops = definition ? cropsOf(definition) : [];
  if (crops.length === 0) return null;
  const seasonal = definition?.production?.seasonal;
  return (
    <>
      <label>
        Grows
        <select
          value={building.production?.assetId}
          disabled={busy}
          onChange={(e) => {
            const { value } = e.target;
            void run(() => game.setCrop(building.id, value));
          }}
        >
          {crops.map((id) => (
            <option key={id} value={id}>
              {resourceName(id)}
            </option>
          ))}
        </select>
      </label>
      {seasonal && (
        <p className="muted">
          Every {seasonal.everyMonths} months also {formatAmounts(seasonal.yields)}.
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** Goods waiting in a building that does not produce by itself. */
function FinishedGoods({
  building,
  collect,
}: {
  building: OwnedBuilding;
  collect: () => Promise<void>;
}) {
  const { busy, error, run } = useCommand();
  const { goods } = contentsNow(building, 0);
  if (totalOf(goods) === 0) return null;
  return (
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
  // Other crops from before, and seasonal harvests.
  const others = Object.fromEntries(
    Object.entries(contentsNow(building, now).goods).filter(([id, n]) => id !== p.assetId && n > 0),
  );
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
      {totalOf(others) > 0 && (
        <p>
          Also holds <AmountList amounts={others} />
        </p>
      )}
      <div className="build-footer">
        <span className={full ? 'form-error' : 'muted'}>
          {stored} / {p.capacity} {!isStopped(building) && full && 'Full, production stopped'}
          {isStopped(building) && 'Production stopped'}
        </span>
        <button
          type="button"
          disabled={busy || stored + totalOf(others) === 0}
          onClick={() => run(collect)}
        >
          Collect
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

function CapitalRegion({ capital, game }: { capital: OwnedBuilding; game: GameState }) {
  const { busy, error, run } = useCommand();
  const definition = buildingDefinition(capital.buildingType);
  const radius = definition?.effects?.collectionRadius ?? 0;
  const served = game.ownBuildings.filter((b) => {
    const other = buildingDefinition(b.buildingType);
    return other && yieldsGoods(definitions, other) && isWithinRadius(b, capital, radius);
  }).length;
  return (
    <div>
      <p className="muted">
        Collects goods from your buildings within {radius} tiles every game hour while you are
        online and for {definitions.config.offlineCollectionHours} hours after. Keeps other players
        from building there. Your armies there take less damage, as if they were{' '}
        {definition?.effects?.defenceBonusPercent}% stronger.
      </p>
      {definition?.incomePerDay && (
        <p className="muted">
          Supplies {formatAmounts(definition.incomePerDay)} per game day by itself.
        </p>
      )}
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
