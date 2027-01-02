import { useState } from 'react';
import { repairCost } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { AssetIcon } from '../components/Assets';
import { activityOf, attackersOf } from '../game/activity';
import { formatTile } from '../game/armies';
import { buildingDefinition, buildingName, definitions } from '../game/definitions';
import { BUILD_CATEGORIES, categoryOf, type BuildCategory } from '../game/placement';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Chips, Empty, Meter } from '../ui/controls';
import { Icon } from '../ui/Icon';

type Filter = 'all' | 'attention' | BuildCategory;

/** Every building of the player and what it is doing. What needs the player comes first. */
export function BuildingsTab() {
  const { game } = usePlay();
  const { showTile, open } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const [filter, setFilter] = useState<Filter>('all');
  if (game.ownBuildings.length === 0) {
    return (
      <Empty icon="buildings">
        You have no buildings yet. Found your capital first: it is free.
        <button type="button" className="btn primary" onClick={() => open('build')}>
          Build
        </button>
      </Empty>
    );
  }
  const order = [...definitions.buildings.keys()];
  const all = game.ownBuildings
    .map((b) => {
      const activity = activityOf(b, game.research, now);
      const attacked = attackersOf(game.armies, b.id).length > 0;
      const definition = buildingDefinition(b.buildingType);
      return {
        b,
        activity,
        attacked,
        category: definition && categoryOf(definition),
        urgent: attacked || activity.attention,
      };
    })
    .sort(
      (x, y) =>
        Number(y.attacked) - Number(x.attacked) ||
        Number(y.urgent) - Number(x.urgent) ||
        order.indexOf(x.b.buildingType) - order.indexOf(y.b.buildingType) ||
        x.b.y - y.b.y ||
        x.b.x - y.b.x,
    );
  const urgent = all.filter((x) => x.urgent).length;
  const shown = all.filter(
    (x) => filter === 'all' || (filter === 'attention' ? x.urgent : x.category === filter),
  );
  const present = new Set(all.map((x) => x.category));
  const repairable = (b: OwnedBuilding) => {
    const definition = buildingDefinition(b.buildingType);
    return (
      definition &&
      b.damagedAt &&
      !b.repairCompletesAt &&
      Object.entries(repairCost(definitions, definition, b.health)).every(
        ([id, n]) => (game.purse[id] ?? 0) >= n,
      )
    );
  };
  return (
    <>
      <Chips
        label="Show"
        value={filter}
        options={[
          { id: 'all' as const, label: 'All', count: all.length },
          ...(urgent > 0 ? [{ id: 'attention' as const, label: 'Needs you', count: urgent }] : []),
          ...BUILD_CATEGORIES.filter((c) => present.has(c.id)),
        ]}
        onChange={setFilter}
      />
      <ul className="lines dense">
        {shown.map(({ b, activity, attacked, urgent: needs }) => (
          <li key={b.id}>
            <button type="button" className="line" onClick={() => showTile({ x: b.x, y: b.y })}>
              <AssetIcon id={b.buildingType} size={32} />
              <span className="line-text">
                <span className="line-title">
                  {b.name ?? buildingName(b.buildingType)}{' '}
                  <small className="muted">{formatTile(b)}</small>
                </span>
                <span className={`line-detail ${attacked ? 'danger' : needs ? 'warn' : ''}`}>
                  {attacked ? 'Under attack' : activity.text}
                </span>
                {activity.progress !== undefined && (
                  <Meter
                    label={activity.text}
                    value={activity.progress}
                    tone={needs ? 'warn' : 'info'}
                  />
                )}
              </span>
            </button>
            {repairable(b) && !attacked ? (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => act(() => game.repairBuilding(b.id))}
              >
                Repair
              </button>
            ) : (
              activity.goods > 0 && (
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  aria-label={`Collect from ${buildingName(b.buildingType)} at ${formatTile(b)}`}
                  onClick={() => act(() => game.collect(b.id))}
                >
                  Collect
                </button>
              )
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function CollectAllButton() {
  const { game } = usePlay();
  const { busy, act } = useAct();
  if (game.ownBuildings.length === 0) return null;
  return (
    <button
      type="button"
      className="btn small"
      title="Send goods to the stores of their buildings, or else to your main inventory"
      disabled={busy}
      onClick={() => act(() => game.collectAll())}
    >
      <Icon name="collect" size={16} />
      Collect all
    </button>
  );
}
