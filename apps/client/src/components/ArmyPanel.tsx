import { useState } from 'react';
import {
  distanceBetween,
  isMoving,
  tileCentre,
  travelTime,
  type GameClock,
  type MapPoint,
} from '@vanguard/game-engine';
import {
  MAX_ARMY_NAME_LENGTH,
  type Army,
  type AssetBalances,
  type UnitHolder,
} from '@vanguard/shared';
import { armyPosition, formatTile, legOf, ownArmies, speedOf, tileOf } from '../game/armies';
import { buildingDefinition, buildingName, definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { describeBuilding, orderFor, siegeDuration } from '../game/orders';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { outOfFuel } from '../game/military';
import { Bombard, Condition, Raiding, Stance } from './ArmyCombat';
import { ArmyIcon, ArmyLink, ArmyStatus } from './ArmyParts';
import { NameForm } from './NameForm';
import { OwnedBy } from './PlayerName';
import { UnitList } from './UnitList';
import { UnitPicker } from './UnitPicker';

interface ArmyPanelProps {
  army: Army;
  game: GameState;
  clock: GameClock;
  playerId: string;
  /** Whether the player is choosing a destination on the map. */
  targeting: boolean;
  onTargeting: (on: boolean) => void;
  /** Where the pointer is while choosing. */
  aim: MapPoint | null;
  onShowArmy: (id: string) => void;
  onShowBattle: (id: string) => void;
  onClose: () => void;
}

/** Inspector for the selected army: orders for its owner, the public view for others. */
export function ArmyPanel(props: ArmyPanelProps) {
  const { army, game, clock, playerId, onShowBattle, onClose } = props;
  const { battleId } = army;
  const own = army.ownerId === playerId;
  const overheard = own ? undefined : game.intelligence.armies[army.id];
  return (
    <aside className="inspector" aria-label="Selected army">
      <header className="panel-header">
        <h2 className="amount">
          <ArmyIcon army={army} size={32} />
          {army.name}
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <p className="muted">
        <OwnedBy item={army} own={own} />, {army.size.toLocaleString()}{' '}
        {army.size === 1 ? 'unit' : 'units'}
      </p>
      <p>
        <ArmyStatus army={army} clock={clock} />
      </p>
      <Truce army={army} clock={clock} />
      {battleId && (
        <button type="button" onClick={() => onShowBattle(battleId)}>
          Show the battle
        </button>
      )}
      {overheard && (
        <>
          <h3>As your radio tower hears it</h3>
          <UnitList units={overheard} />
        </>
      )}
      {army.units ? (
        <OwnArmy {...props} units={army.units} />
      ) : (
        !own && <Pursue target={army} game={game} />
      )}
    </aside>
  );
}

/** Says so while an army cannot be drawn into a battle. */
function Truce({ army, clock }: { army: Army; clock: GameClock }) {
  const left = Date.parse(army.engageableFrom) - useGameTime(clock);
  if (army.battleId || left <= 0) return null;
  return <p className="muted">Cannot be drawn into a battle for {formatDuration(left)}</p>;
}

/** Sends one of the player's armies after this one. */
function Pursue({ target, game }: { target: Army; game: GameState }) {
  const [chosenId, setChosenId] = useState('');
  const { busy, error, run } = useCommand();
  const free = ownArmies(game.armies).filter(({ army }) => !army.battleId);
  const chosen = (free.find(({ army }) => army.id === chosenId) ?? free[0])?.army;
  if (!chosen) return null;
  const pursuing = chosen.pursuingArmyId === target.id;
  return (
    <>
      <h3>Pursue</h3>
      <label>
        With
        <select value={chosen.id} onChange={(e) => setChosenId(e.target.value)}>
          {free.map(({ army }) => (
            <option key={army.id} value={army.id}>
              {army.name} ({army.size.toLocaleString()} units)
            </option>
          ))}
        </select>
      </label>
      <div className="build-footer">
        <button
          type="button"
          disabled={busy || pursuing}
          onClick={() => run(() => game.pursueArmy(chosen.id, target.id))}
        >
          {pursuing ? 'In pursuit' : 'Pursue'}
        </button>
      </div>
      <p className="muted">
        It follows this army wherever it goes. They fight within{' '}
        {definitions.config.battle.engagementRadius} tiles of each other.
      </p>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

function OwnArmy({
  army,
  units,
  game,
  clock,
  targeting,
  onTargeting,
  aim,
  playerId,
  onShowArmy,
}: ArmyPanelProps & { units: AssetBalances }) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const moving = isMoving(legOf(army), now);
  const speed = speedOf(units, game.research, now, outOfFuel(units, army));
  const target = game.armies.find((a) => a.id === army.pursuingArmyId);
  const { engagementRadius, retreatLossPercent } = definitions.config.battle;
  const building = game.worldBuildings.find((b) => b.id === army.target?.buildingId);
  return (
    <>
      {target && (
        <p className="amount">
          In pursuit of <ArmyLink army={target} own={false} onShowArmy={onShowArmy} />
        </p>
      )}
      {army.joiningBattleId && <p>On its way to join a battle</p>}
      {army.raidingConvoyId && <p>On its way to raid a convoy</p>}
      {army.safeConductFrom && (
        <p className="note">
          Delivering a trade. {nameOfPlayer(game, army.safeConductFrom)} leaves it alone until it
          arrives or you give it another order.
        </p>
      )}
      {building && army.target && (
        <p>
          {army.target.order === 'station'
            ? 'Going into '
            : army.attackingBuildingId
              ? 'Attacking '
              : 'Going to attack '}
          {describeBuilding(building, playerId)}
        </p>
      )}
      <div className="build-footer">
        <button type="button" aria-pressed={targeting} onClick={() => onTargeting(!targeting)}>
          {targeting
            ? 'Cancel'
            : moving
              ? 'Change destination'
              : army.battleId
                ? 'Retreat'
                : 'Move'}
        </button>
        {(moving || army.target || army.bombarding) && (
          <button type="button" disabled={busy} onClick={() => run(() => game.stopArmy(army.id))}>
            {army.battleId ? 'Turn and fight' : 'Stop'}
          </button>
        )}
      </div>
      {targeting ? (
        <p className="note">
          {aim && speed > 0 ? (
            <Preview army={army} units={units} aim={aim} speed={speed} now={now} game={game} />
          ) : (
            'Click a destination on the map. Esc cancels.'
          )}
        </p>
      ) : (
        <p className="muted">
          {army.battleId
            ? `To retreat, send it more than ${engagementRadius} tiles away. It takes fire without returning it on the way out, and then leaves ${retreatLossPercent}% behind.`
            : 'Or right-click the map to send it there. It goes into your own garrisons, and attacks the buildings of others.'}
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
      <h3>Units</h3>
      <UnitList units={units} />
      <p className="muted">Speed: {speed.toFixed(1)} tiles per hour</p>
      <Condition army={army} now={now} />
      <Stance army={army} game={game} />
      <Raiding army={army} game={game} />
      <Bombard army={army} units={units} game={game} now={now} />
      <h3>Reorganise</h3>
      {army.battleId ? (
        <p className="muted">Not during a battle.</p>
      ) : moving ? (
        <p className="muted">
          An army must stand still to be split, merged or stationed in a garrison.
        </p>
      ) : (
        <Reorganise army={army} units={units} game={game} now={now} onShowArmy={onShowArmy} />
      )}
      <NameForm
        key={army.name}
        current={army.name}
        maxLength={MAX_ARMY_NAME_LENGTH}
        placeholder="Leave empty for a random name"
        onSave={(name) => game.nameArmy(army.id, name)}
      />
    </>
  );
}

/** What a click at the pointer would do. */
function Preview({
  army,
  units,
  aim,
  speed,
  now,
  game,
}: {
  army: Army;
  units: AssetBalances;
  aim: MapPoint;
  speed: number;
  now: number;
  game: GameState;
}) {
  const order = orderFor(army, aim, game.worldBuildings);
  // An attack begins as soon as the building is in range.
  const short = order.type === 'attack' ? definitions.config.siege.range : 0;
  const distance = Math.max(0, distanceBetween(armyPosition(army, now), aim) - short);
  const journey = `${distance.toFixed(1)} tiles, ${formatDuration(travelTime(distance, speed))}`;
  if (order.type === 'move') return `To ${formatTile(tileOf(aim))}: ${journey}`;
  const name = describeBuilding(order.building, army.ownerId);
  if (order.type === 'station') return `Go into ${name}: ${journey}`;
  const duration = siegeDuration(units, order.building);
  return duration === null
    ? `Too weak to attack ${name}`
    : `Attack ${name}: ${journey}, then ${formatDuration(duration)} to destroy it`;
}

interface Target {
  key: string;
  label: string;
  /** Null for a new army. */
  holder: UnitHolder | null;
}

/** Splits the army, or moves units into an army or garrison beside it. */
function Reorganise({
  army,
  units,
  game,
  now,
  onShowArmy,
}: {
  army: Army;
  units: AssetBalances;
  game: GameState;
  now: number;
  onShowArmy: (id: string) => void;
}) {
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const position = armyPosition(army, now);
  const near = (p: MapPoint) =>
    distanceBetween(position, p) <= definitions.config.army.interactionRange;
  const targets: Target[] = [
    ...game.ownBuildings
      .filter(
        (b) =>
          b.status === 'active' &&
          buildingDefinition(b.buildingType)?.garrison &&
          near(tileCentre(b)),
      )
      .map((b) => ({
        key: b.id,
        label: `${buildingName(b.buildingType)} ${formatTile(b)}`,
        holder: { type: 'building' as const, id: b.id },
      })),
    ...game.armies
      .filter(
        (a) =>
          a.units &&
          !a.battleId &&
          a.id !== army.id &&
          !isMoving(legOf(a), now) &&
          near(a.destination),
      )
      .map((a) => ({
        key: a.id,
        label: `${a.name} (${a.size.toLocaleString()} units)`,
        holder: { type: 'army' as const, id: a.id },
      })),
    ...(army.size > 1 ? [{ key: 'new', label: 'A new army', holder: null }] : []),
  ];
  const target = targets.find((t) => t.key === chosenKey) ?? targets[0];
  if (!target) {
    return (
      <p className="muted">
        There is no army or garrison of yours within {definitions.config.army.interactionRange}{' '}
        tile.
      </p>
    );
  }
  const from: UnitHolder = { type: 'army', id: army.id };
  const { holder } = target;
  return (
    <>
      <label>
        Move units into
        <select value={target.key} onChange={(e) => setChosenKey(e.target.value)}>
          {targets.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <UnitPicker
        key={`${target.key}:${JSON.stringify(units)}`}
        available={units}
        startWith={holder ? 'all' : 'none'}
        keepOne={!holder}
        submitLabel={!holder ? 'Split' : holder.type === 'army' ? 'Merge' : 'Station'}
        onSubmit={async (chosen) => {
          if (holder) await game.transferArmyUnits({ from, to: holder, units: chosen });
          else onShowArmy(await game.createArmy({ from, units: chosen }));
        }}
      />
    </>
  );
}

/** The other party of a trade, as far as the trades list names them. */
const nameOfPlayer = (game: GameState, id: string): string =>
  game.trades.flatMap((t) => [t.seller, t.recipient]).find((p) => p?.id === id)?.name ??
  'The other player';
