import { useState } from 'react';
import { distanceBetween, isMoving, isWithinRadius, tileCentre } from '@vanguard/game-engine';
import type { AssetAmounts, UnitHolder } from '@vanguard/shared';
import { AssetIcon, UNIT_IDS } from '../components/Assets';
import { unitStats } from '../components/UnitSlots';
import { armyPosition, legOf, speedOf } from '../game/armies';
import { totalOf } from '../game/contents';
import { assetName, buildingDefinition, definitions } from '../game/definitions';
import { formatCompact } from '../game/format';
import { placeName } from '../game/stores';
import { garrisons, unitsIn } from '../game/trades';
import { useNow, usePlay } from '../state/play';
import { useUi, type Dialog as OpenDialog } from '../state/ui';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { Failure } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';
import { Dialog } from '../ui/Window';

const NEW_ARMY = 'new';

/** Somewhere that units are, or can go. */
interface Place {
  key: string;
  label: string;
  units: AssetAmounts;
  /** Null for an army that does not exist yet. */
  holder: UnitHolder | null;
}

function placeOf(game: GameState, holder: UnitHolder): Place | null {
  if (holder.type === 'army') {
    const army = game.armies.find((a) => a.id === holder.id);
    return army?.units ? { key: army.id, label: army.name, units: army.units, holder } : null;
  }
  const building = game.ownBuildings.find((b) => b.id === holder.id);
  return building
    ? { key: building.id, label: placeName(building), units: unitsIn(building), holder }
    : null;
}

/** Everywhere that units can go from here at once (spec 12.4). */
function destinationsOf(game: GameState, from: Place, now: number): Place[] {
  const { holder } = from;
  if (!holder) return [];
  const { interactionRange } = definitions.config.army;
  const building = game.ownBuildings.find((b) => b.id === holder.id);
  const army = game.armies.find((a) => a.id === holder.id);
  const isGarrison = building && buildingDefinition(building.buildingType)?.garrison;
  const at = (type: UnitHolder['type'], id: string) => placeOf(game, { type, id }) ?? [];

  // Units that a factory has finished are moved to a garrison around it.
  if (building && !isGarrison) {
    const range = definitions.config.unitTransferRange;
    return garrisons(game.ownBuildings)
      .filter((b) => isWithinRadius(building, b, range))
      .flatMap((b) => at('building', b.id));
  }
  const position = building ? tileCentre(building) : army ? armyPosition(army, now) : null;
  if (!position) return [];
  const armies = game.armies
    .filter(
      (a) =>
        a.units &&
        a.id !== holder.id &&
        !a.battleId &&
        !isMoving(legOf(a), now) &&
        distanceBetween(position, a.destination) <= interactionRange,
    )
    .flatMap((a) => at('army', a.id));
  const homes = army
    ? garrisons(game.ownBuildings)
        .filter((b) => distanceBetween(position, tileCentre(b)) <= interactionRange)
        .flatMap((b) => at('building', b.id))
    : [];
  const all = [...homes, ...armies];
  const canSplit = building || totalOf(from.units) > 1;
  return canSplit ? [...all, { key: NEW_ARMY, label: 'A new army', units: {}, holder: null }] : all;
}

/**
 * Moves units between two places: out of a garrison as an army, from one army to
 * another, into a garrison, or from a factory to a garrison. It is always the
 * same window, with what stays on the left and what goes on the right.
 */
export function TroopsDialog({ dialog }: { dialog: Extract<OpenDialog, { kind: 'troops' }> }) {
  const { game } = usePlay();
  const { setDialog, showArmy } = useUi();
  const now = useNow();
  const [fromHolder, setFromHolder] = useState(dialog.from);
  const [toKey, setToKey] = useState(dialog.to);
  const { busy, error, run } = useCommand();
  /** How many go, by type. Null until the player changes it: then all go, except into a new army. */
  const [chosen, setChosen] = useState<Readonly<Record<string, number>> | null>(null);
  const close = () => setDialog(null);

  const from = placeOf(game, fromHolder);
  const options = from ? destinationsOf(game, from, now) : [];
  const to = options.find((o) => o.key === toKey) ?? options[0];
  if (!from || !to) {
    return (
      <Dialog title="Move units" onClose={close}>
        <p>
          {from && fromHolder.type === 'building'
            ? `These units need a home. Build a barracks or an outpost within ${definitions.config.unitTransferRange} tiles.`
            : 'There is nothing beside it that units could go to.'}
        </p>
      </Dialog>
    );
  }

  const splits = from.holder?.type === 'army' && to.holder === null;
  const present = UNIT_IDS.filter((id) => (from.units[id] ?? 0) > 0);
  const others = UNIT_IDS.filter((id) => !from.units[id] && (to.units[id] ?? 0) > 0);
  const suggested = splits ? {} : from.units;
  const goes = Object.fromEntries(
    present.flatMap((id): [string, number][] => {
      const n = Math.min((chosen ?? suggested)[id] ?? 0, from.units[id] ?? 0);
      return n > 0 ? [[id, n]] : [];
    }),
  );
  const size = totalOf(goes);
  const left = totalOf(from.units) - size;
  const after = { ...to.units };
  for (const [id, n] of Object.entries(goes)) after[id] = (after[id] ?? 0) + n;
  const set = (id: string, n: number) => setChosen({ ...goes, [id]: n });
  const nobodyLeft = splits && left === 0;

  const canTurn =
    to.holder !== null &&
    totalOf(to.units) > 0 &&
    destinationsOf(game, to, now).some((p) => p.key === from.key);
  const verb = !to.holder
    ? splits
      ? 'Split off'
      : 'Deploy'
    : to.holder.type === 'building'
      ? 'Station'
      : left === 0 && from.holder?.type === 'army'
        ? 'Merge'
        : 'Reinforce';

  const submit = () =>
    run(async () => {
      const { holder } = from;
      if (!holder) return;
      if (!to.holder) {
        const id = await game.createArmy({ from: holder, units: goes });
        showArmy(id);
        return;
      }
      if (holder.type === 'building' && to.holder.type === 'building') {
        await game.transferUnits(holder.id, { toBuildingId: to.holder.id, units: goes });
      } else {
        await game.transferArmyUnits({ from: holder, to: to.holder, units: goes });
        if (left === 0 && holder.type === 'army' && to.holder.type === 'army') {
          showArmy(to.holder.id);
        }
      }
      close();
    });

  const moves = !to.holder || to.holder.type === 'army';
  return (
    <Dialog
      title="Move units"
      onClose={close}
      footer={
        <>
          <div className="dialog-summary">
            <Failure message={error} />
            {nobodyLeft ? (
              <span className="warn">Somebody has to stay behind.</span>
            ) : (
              size > 0 &&
              moves && (
                <span className="muted">
                  {to.holder ? `${to.label} will go` : 'The new army goes'}{' '}
                  {speedOf(after, game.research, now).toFixed(1)} tiles an hour
                </span>
              )
            )}
          </div>
          <button
            type="button"
            className="btn primary"
            disabled={busy || size === 0 || nobodyLeft}
            onClick={submit}
          >
            {verb} {size > 0 && size.toLocaleString()}
          </button>
        </>
      }
    >
      <div className="sides">
        <div className="side">
          <small>From</small>
          <strong>{from.label}</strong>
          <span className="number">{left.toLocaleString()} stay</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          disabled={!canTurn}
          title="The other way round"
          aria-label="The other way round"
          onClick={() => {
            if (!to.holder) return;
            setFromHolder(to.holder);
            setToKey(from.key);
            setChosen(null);
          }}
        >
          <Icon name={canTurn ? 'swap' : 'march'} />
        </button>
        <div className="side">
          <label>
            <small>To</small>
            {options.length > 1 ? (
              <select
                value={to.key}
                onChange={(e) => {
                  setToKey(e.target.value);
                  setChosen(null);
                }}
              >
                {options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <strong>{to.label}</strong>
            )}
          </label>
          <span className="number">{totalOf(after).toLocaleString()} then</span>
        </div>
      </div>
      <ul className="unit-rows">
        {present.map((id) => {
          const held = from.units[id] ?? 0;
          const n = goes[id] ?? 0;
          return (
            <li key={id}>
              <span className="unit-picture" title={unitStats(id)}>
                <AssetIcon id={id} size={32} />
              </span>
              <div className="unit-move">
                <div className="unit-line">
                  <strong>{assetName(id)}</strong>
                  <span className="number">
                    {formatCompact(held - n)} <Icon name="right" size={12} />{' '}
                    {formatCompact(after[id] ?? 0)}
                  </span>
                </div>
                <Quantity
                  label={assetName(id)}
                  value={n}
                  max={held}
                  onChange={(value) => set(id, value)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {others.length > 0 && (
        <p className="muted">
          Already there:{' '}
          {others.map((id) => `${to.units[id]} ${assetName(id).toLowerCase()}`).join(', ')}
        </p>
      )}
      <div className="row">
        <button type="button" className="btn small" onClick={() => setChosen(from.units)}>
          Everyone
        </button>
        <button type="button" className="btn small" onClick={() => setChosen({})}>
          Nobody
        </button>
      </div>
    </Dialog>
  );
}
