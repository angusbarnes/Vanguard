import { useState } from 'react';
import {
  distanceBetween,
  isMoving,
  tileCentre,
  travelTime,
  type GameClock,
  type MapPoint,
} from '@vanguard/game-engine';
import type { Army, AssetBalances, UnitHolder } from '@vanguard/shared';
import { armyName, armyPosition, formatTile, legOf, speedOf, tileOf } from '../game/armies';
import { buildingDefinition, buildingName, definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { ArmyStatus } from './ArmyParts';
import { AssetIcon } from './Assets';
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
  onClose: () => void;
}

/** Inspector for the selected army: orders for its owner, the public view for others. */
export function ArmyPanel(props: ArmyPanelProps) {
  const { army, clock, playerId, onClose } = props;
  const own = army.ownerId === playerId;
  return (
    <aside className="inspector" aria-label="Selected army">
      <header className="panel-header">
        <h2 className="amount">
          <AssetIcon id={own ? 'army_own' : 'army_rival'} size={24} />
          {armyName(army)}
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <p className="muted">
        Owned by {own ? 'you' : army.ownerName}, {army.size.toLocaleString()}{' '}
        {army.size === 1 ? 'unit' : 'units'}
      </p>
      <p>
        <ArmyStatus army={army} clock={clock} />
      </p>
      {army.units && <OwnArmy {...props} units={army.units} />}
    </aside>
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
  onShowArmy,
}: ArmyPanelProps & { units: AssetBalances }) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const moving = isMoving(legOf(army), now);
  const speed = speedOf(units, game.research, now);
  const distance = aim && distanceBetween(armyPosition(army, now), aim);
  return (
    <>
      <div className="build-footer">
        <button type="button" aria-pressed={targeting} onClick={() => onTargeting(!targeting)}>
          {targeting ? 'Cancel' : moving ? 'Change destination' : 'Move'}
        </button>
        {moving && (
          <button type="button" disabled={busy} onClick={() => run(() => game.stopArmy(army.id))}>
            Stop
          </button>
        )}
      </div>
      {targeting ? (
        <p className="note">
          {aim && distance !== null && speed > 0
            ? `To ${formatTile(tileOf(aim))}: ${distance.toFixed(1)} tiles, ${formatDuration(travelTime(distance, speed))}`
            : 'Click a destination on the map. Esc cancels.'}
        </p>
      ) : (
        <p className="muted">Or right-click the map to send it there.</p>
      )}
      {error && <p className="form-error">{error}</p>}
      <h3>Units</h3>
      <UnitList units={units} />
      <p className="muted">Speed: {speed.toFixed(1)} tiles per hour</p>
      <h3>Reorganise</h3>
      {moving ? (
        <p className="muted">
          An army must stand still to be split, merged or stationed in a garrison.
        </p>
      ) : (
        <Reorganise army={army} units={units} game={game} now={now} onShowArmy={onShowArmy} />
      )}
    </>
  );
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
      .filter((a) => a.units && a.id !== army.id && !isMoving(legOf(a), now) && near(a.destination))
      .map((a) => ({
        key: a.id,
        label: `${armyName(a)} (${a.size.toLocaleString()} units)`,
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
