import type { GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { describeBoost, influencesOf, usefulBoosts } from '../game/abilities';
import { buildingDefinition } from '../game/definitions';
import { formatAmounts, formatDuration } from '../game/format';
import { effectsNow } from '../game/military';
import { capitalsOf, isServedBy } from '../game/stores';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { CargoForm } from './CargoForm';

/** What a building does to those around it, and what they do for it. */
export function Influences({
  building,
  game,
  clock,
}: {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}) {
  const now = useGameTime(clock);
  const definition = buildingDefinition(building.buildingType);
  if (!definition) return null;
  const lines = influencesOf(definition, effectsNow(game.research, now));
  const boosts = usefulBoosts(building, definition);
  return (
    <>
      {boosts.length > 0 && <p className="gain">{boosts.map(describeBoost).join(', ')}</p>}
      {lines.length > 0 && (
        <ul className="ability-list muted">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {lines.length > 0 && building.damagedAt && !definition.worksWhileDamaged && (
        <p className="warn">It does nothing until it is repaired.</p>
      )}
      {definition.upkeep && !building.damagedAt && (
        <Upkeep building={building} needs={definition.upkeep} clock={clock} />
      )}
    </>
  );
}

function Upkeep({
  building,
  needs,
  clock,
}: {
  building: OwnedBuilding;
  needs: Readonly<Record<string, number>>;
  clock: GameClock;
}) {
  const now = useGameTime(clock);
  const left = building.supplied ? Date.parse(building.supplied.until) - now : 0;
  return left > 0 ? (
    <p className="gain">Running, with enough for {formatDuration(left)}</p>
  ) : (
    <p className="warn">
      Not running. It starts at the next full hour if your inventory or a warehouse that supplies it
      has {formatAmounts(needs)}.
    </p>
  );
}

/** The trophies on display in a museum, and those that could be. */
export function Exhibition({ building, game }: { building: OwnedBuilding; game: GameState }) {
  const exhibits = buildingDefinition(building.buildingType)?.exhibits;
  if (!exhibits) return null;
  const shown = game.trophies.filter((t) => t.buildingId === building.id);
  const stored = game.trophies.filter((t) => t.buildingId === null);
  const income = Object.fromEntries(
    Object.entries(exhibits.incomePerDayEach).map(([id, n]) => [id, n * shown.length]),
  );
  const served = capitalsOf(game.ownBuildings).some((c) => isServedBy(c, building));
  return (
    <>
      <p>
        {shown.length} / {exhibits.capacity} trophies on display
        {shown.length > 0 && `, for ${formatAmounts(income)} a day`}
      </p>
      <progress max={exhibits.capacity} value={shown.length} />
      <p className="muted">
        Whoever destroys it takes them all.
        {!served && ' Trophies can be brought and taken while one of your capitals reaches it.'}
      </p>
      {stored.length === 0 && shown.length === 0 && (
        <p className="muted">You have none yet. Every battle you win brings you one.</p>
      )}
      {served && (
        <>
          {stored.length > 0 && (
            <details>
              <summary>Put trophies on display</summary>
              <CargoForm
                goods={{}}
                trophies={stored}
                destinations={[
                  {
                    key: building.id,
                    label: 'This museum, at once',
                    freeSpace: building.freeSpace,
                    verb: 'Put on display',
                    send: (cargo) => game.moveStock(building.id, { direction: 'in', ...cargo }),
                  },
                ]}
              />
            </details>
          )}
          {shown.length > 0 && (
            <details>
              <summary>Take trophies back</summary>
              <CargoForm
                goods={{}}
                trophies={shown}
                destinations={[
                  {
                    key: 'main',
                    label: 'Main inventory, at once',
                    freeSpace: null,
                    verb: 'Take back',
                    send: (cargo) => game.moveStock(building.id, { direction: 'out', ...cargo }),
                  },
                ]}
              />
            </details>
          )}
        </>
      )}
    </>
  );
}
