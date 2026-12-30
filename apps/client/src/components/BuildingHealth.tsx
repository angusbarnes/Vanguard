import { useState } from 'react';
import { repairCost } from '@vanguard/game-engine';
import type { OwnedBuilding, PublicBuilding } from '@vanguard/shared';
import { armyName, ownArmies } from '../game/armies';
import { formatHealth, isStopped } from '../game/contents';
import { buildingDefinition, definitions } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import { siegeDuration } from '../game/orders';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { ArmyLink } from './ArmyParts';
import { AmountList } from './Assets';
import { ProjectLine } from './Projects';

/** Damage to a building and who is causing it. Its owner can have it repaired. */
export function BuildingHealth({
  building,
  own,
  game,
  onShowArmy,
}: {
  building: PublicBuilding;
  own: boolean;
  game: GameState;
  onShowArmy: (id: string) => void;
}) {
  const definition = buildingDefinition(building.buildingType);
  const attackers = game.armies.filter((a) => a.attackingBuildingId === building.id);
  if (!definition || (!building.damagedAt && attackers.length === 0)) return null;
  return (
    <div>
      {attackers.map((army) => (
        <p key={army.id} className="amount warn">
          Under attack by <ArmyLink army={army} own={army.units !== null} onShowArmy={onShowArmy} />
        </p>
      ))}
      <p>
        Health: {building.health} / {definition.health}
        {building.damagedAt && ` (${formatHealth(building)})`}
      </p>
      <progress className="health" max={definition.health} value={building.health} />
      {building.repairStartedAt && building.repairCompletesAt && game.clock && (
        <ProjectLine
          label="Repairs"
          startedAt={building.repairStartedAt}
          completesAt={building.repairCompletesAt}
          clock={game.clock}
        />
      )}
      {own && isStopped(building) && (
        <p className="warn">Damaged. It does not work until it is repaired.</p>
      )}
      {own && building.damagedAt && !building.repairCompletesAt && (
        <Repair building={building} besieged={attackers.length > 0} game={game} />
      )}
    </div>
  );
}

function Repair({
  building,
  besieged,
  game,
}: {
  building: PublicBuilding;
  besieged: boolean;
  game: GameState;
}) {
  const { busy, error, run } = useCommand();
  const definition = buildingDefinition(building.buildingType);
  if (!definition) return null;
  const cost = repairCost(definitions, definition, building.health);
  const affordable = Object.entries(cost).every(([id, n]) => (game.balances[id] ?? 0) >= n);
  return (
    <>
      <p className="muted">
        Repairs take a builder{' '}
        {formatDuration(minutesToMs(definitions.config.construction.repairMinutes))}.
      </p>
      <div className="build-footer">
        <AmountList amounts={cost} balances={game.balances} />
        <button
          type="button"
          disabled={busy || besieged || !affordable}
          title={
            besieged
              ? 'Drive the attackers away first'
              : affordable
                ? undefined
                : 'Not enough resources'
          }
          onClick={() => run(() => game.repairBuilding(building.id))}
        >
          Repair
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** Sends one of the player's armies against another player's building. */
export function AttackBuilding({ building, game }: { building: PublicBuilding; game: GameState }) {
  const [chosenId, setChosenId] = useState('');
  const { busy, error, run } = useCommand();
  const free = ownArmies(game.armies).filter(({ army }) => !army.battleId);
  const chosen = free.find(({ army }) => army.id === chosenId) ?? free[0];
  if (!chosen) return null;
  const { army, units } = chosen;
  const ordered = army.target?.order === 'attack' && army.target.buildingId === building.id;
  const duration = siegeDuration(units, building);
  return (
    <>
      <h3>Attack</h3>
      <label>
        With
        <select value={army.id} onChange={(e) => setChosenId(e.target.value)}>
          {free.map((f) => (
            <option key={f.army.id} value={f.army.id}>
              {armyName(f.army)} ({f.army.size.toLocaleString()} units)
            </option>
          ))}
        </select>
      </label>
      <div className="build-footer">
        <button
          type="button"
          disabled={busy || ordered || duration === null}
          onClick={() => run(() => game.attackBuilding(army.id, building.id))}
        >
          {ordered ? 'Attack ordered' : 'Attack'}
        </button>
      </div>
      <p className="muted">
        {duration === null
          ? 'This army is too weak to damage a building.'
          : `Once there, it needs ${formatDuration(duration)} to destroy it, if nobody interferes. It takes ${definitions.config.siege.lootPercent}% of the goods and equipment inside.`}
      </p>
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

/** Whether the units inside go after enemies who come close. */
export function DefensiveSetting({ building, game }: { building: OwnedBuilding; game: GameState }) {
  const { busy, error, run } = useCommand();
  const garrison = buildingDefinition(building.buildingType)?.garrison;
  if (!garrison) return null;
  const { defensiveRadius } = garrison;
  return (
    <>
      <p className="muted">The units inside come out and fight when this building is attacked.</p>
      {defensiveRadius !== null && (
        <label className="check-line">
          <input
            type="checkbox"
            checked={building.defensive}
            disabled={busy}
            onChange={(e) => {
              const { checked } = e.target;
              void run(() => game.setDefensive(building.id, checked));
            }}
          />
          Attack every enemy within {defensiveRadius} tiles
        </label>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}
