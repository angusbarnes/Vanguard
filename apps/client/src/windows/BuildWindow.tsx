import { useState } from 'react';
import type { BuildingDefinition } from '@vanguard/shared';
import { PayFrom } from '../components/PayFrom';
import { AmountList, AssetIcon } from '../components/Assets';
import { abilitiesOf } from '../game/abilities';
import { definitions, resourceName } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import {
  BUILD_CATEGORIES,
  categoryOf,
  nextCost,
  refusalOf,
  type BuildCategory,
} from '../game/placement';
import { builderStatus } from '../game/projects';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Chips, Hint } from '../ui/controls';
import { Icon } from '../ui/Icon';

type Filter = 'all' | BuildCategory;

/** Everything there is to build. Choosing something goes on to choosing where. */
export function BuildTab() {
  const { game } = usePlay();
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('all');
  const { builders, busy, waiting, wait } = builderStatus(game.ownBuildings, now);
  const all = [...definitions.buildings.values()].map((definition) => ({
    definition,
    refusal: refusalOf(definition, game),
  }));
  const shown = all.filter((x) => filter === 'all' || categoryOf(x.definition) === filter);
  const possible = shown
    .filter((x) => !x.refusal)
    .sort((a, b) => rank(a.definition) - rank(b.definition));
  const locked = shown.filter((x) => x.refusal);
  function rank(d: BuildingDefinition) {
    return game.freeConstructions.includes(d.id) ? 0 : 1;
  }
  return (
    <>
      <p className="with-icon">
        <Icon name="build" size={18} />
        <span>
          {busy} of {builders} builders at work
          {waiting > 0 && `, ${waiting} waiting`}
          {wait > 0 && (
            <span className="warn">. The next project starts in {formatDuration(wait)}</span>
          )}
        </span>
      </p>
      <Chips
        label="Kind of building"
        value={filter}
        options={[{ id: 'all' as const, label: 'All' }, ...BUILD_CATEGORIES]}
        onChange={setFilter}
      />
      <PayFrom
        cost={Object.assign(
          {},
          ...possible.map(({ definition: d }) => nextCost(d, game.ownBuildings)),
        )}
      />
      <ul className="cards">
        {possible.map(({ definition }) => (
          <Plan key={definition.id} definition={definition} refusal={null} />
        ))}
        {locked.map(({ definition, refusal }) => (
          <Plan key={definition.id} definition={definition} refusal={refusal} />
        ))}
      </ul>
    </>
  );
}

function Plan({
  definition: d,
  refusal,
}: {
  definition: BuildingDefinition;
  refusal: string | null;
}) {
  const { game } = usePlay();
  const { startPlacing } = useUi();
  const free = game.freeConstructions.includes(d.id);
  const { durationMinutes, costMultiplier = 1 } = d.construction;
  const cost = nextCost(d, game.ownBuildings);
  const owned = game.ownBuildings.filter((b) => b.buildingType === d.id).length;
  const { deposit } = d.placement;
  const abilities = abilitiesOf(d);
  return (
    <li className={refusal ? 'tile-card plan locked' : 'tile-card plan'}>
      <button
        type="button"
        className="line"
        disabled={refusal !== null}
        onClick={() => startPlacing(d.id)}
      >
        <span className="slot-picture">
          <AssetIcon id={d.id} size={32} />
          {owned > 0 && <span className="slot-count">{owned}</span>}
        </span>
        <span className="line-text">
          <span className="line-title">{d.name}</span>
          {refusal ? (
            <span className="line-detail with-icon">
              <Icon name="lock" size={14} />
              {refusal}
            </span>
          ) : free ? (
            <span className="gain">Your first is free, and stands at once</span>
          ) : (
            <span className="plan-cost">
              <AmountList amounts={cost} balances={game.purse} compact />
              <span className="with-icon muted">
                <Icon name="clock" size={14} />
                {formatDuration(minutesToMs(durationMinutes))}
              </span>
            </span>
          )}
        </span>
      </button>
      <Hint label={`About: ${d.name}`}>
        <strong>{d.name}</strong>
        <p>{d.description}</p>
        {costMultiplier > 1 && <p>Each one you have makes the next {costMultiplier}× dearer.</p>}
        {deposit && (
          <p>
            Works {deposit.resources.map((id) => resourceName(id).toLowerCase()).join(', ')}
            {deposit.range > 0 &&
              `, up to ${deposit.range} ${deposit.range === 1 ? 'tile' : 'tiles'} away`}
            .
          </p>
        )}
        {abilities.length > 0 && (
          <ul className="bullets">
            {abilities.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </Hint>
    </li>
  );
}
