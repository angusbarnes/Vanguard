import { useState } from 'react';
import { distanceBetween, isMoving, tileCentre, type GameClock } from '@vanguard/game-engine';
import type { AssetBalances, OwnedBuilding, UnitHolder } from '@vanguard/shared';
import { armyName, legOf, speedOf } from '../game/armies';
import { totalOf } from '../game/contents';
import { definitions } from '../game/definitions';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { DefensiveSetting } from './BuildingHealth';
import { UnitList } from './UnitList';
import { UnitPicker } from './UnitPicker';

/** Units stationed in a building, and sending them out as an army. */
export function Garrison({
  building,
  units,
  game,
  clock,
  onShowArmy,
}: {
  building: OwnedBuilding;
  units: AssetBalances;
  game: GameState;
  clock: GameClock;
  onShowArmy: (id: string) => void;
}) {
  const now = useGameTime(clock);
  const [chosenId, setChosenId] = useState('');
  const { interactionRange } = definitions.config.army;
  const beside = game.armies.filter(
    (a) =>
      a.units &&
      !a.battleId &&
      !isMoving(legOf(a), now) &&
      distanceBetween(tileCentre(building), a.destination) <= interactionRange,
  );
  const joined = beside.find((a) => a.id === chosenId);
  const from: UnitHolder = { type: 'building', id: building.id };
  return (
    <>
      <h3>Garrison</h3>
      <UnitList units={units} />
      <DefensiveSetting building={building} game={game} />
      {totalOf(units) > 0 && (
        <>
          <h3>Send out</h3>
          {beside.length > 0 && (
            <label>
              As
              <select value={joined?.id ?? ''} onChange={(e) => setChosenId(e.target.value)}>
                <option value="">A new army</option>
                {beside.map((a) => (
                  <option key={a.id} value={a.id}>
                    Reinforcements for {armyName(a)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <UnitPicker
            key={JSON.stringify(units)}
            available={units}
            startWith="all"
            submitLabel={joined ? 'Reinforce' : 'Deploy'}
            describe={(chosen) => {
              const all = { ...joined?.units };
              for (const [id, n] of Object.entries(chosen)) all[id] = (all[id] ?? 0) + n;
              return (
                <p className="muted">
                  Army speed: {speedOf(all, game.research, now).toFixed(1)} tiles per hour
                </p>
              );
            }}
            onSubmit={async (chosen) => {
              if (joined) {
                await game.transferArmyUnits({
                  from,
                  to: { type: 'army', id: joined.id },
                  units: chosen,
                });
              } else onShowArmy(await game.createArmy({ from, units: chosen }));
            }}
          />
        </>
      )}
    </>
  );
}
