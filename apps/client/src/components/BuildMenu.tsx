import { useState } from 'react';
import { productionProfile, validatePlacement, workableDeposits } from '@vanguard/game-engine';
import type { BuildingDefinition, DepositRef, PositionedDeposit } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { buildingDefinition, definitions, gradeName, resourceName } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import type { WorldMapData } from '../game/map/WorldMapData';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AmountList } from './Assets';

interface BuildMenuProps {
  tile: TileCoordinate;
  world: WorldMapData;
  game: GameState;
  playerId: string;
}

/** What can be built on an empty tile, and why not. */
export function BuildMenu(props: BuildMenuProps) {
  return (
    <ul className="build-menu">
      {[...definitions.buildings.values()].map((definition) => (
        <BuildOption key={definition.id} definition={definition} {...props} />
      ))}
    </ul>
  );
}

const depositKey = (d: DepositRef) => `${d.x},${d.y},${d.resourceId}`;

function BuildOption({
  definition,
  tile,
  world,
  game,
  playerId,
}: BuildMenuProps & { definition: BuildingDefinition }) {
  const { busy, error, run } = useCommand();
  const [chosenKey, setChosenKey] = useState<string | null>(null);

  // Rival lumbermills are not known to be using a deposit; the server will say so.
  const inUse = new Set(game.ownBuildings.map((b) => b.deposit && depositKey(b.deposit)));
  const deposits = world
    .depositsNear(tile.x, tile.y, definition.placement.deposit?.range ?? 0)
    .map((d) => ({ ...d, inUse: inUse.has(depositKey(d)) }));
  const options = bestFirst(definition, workableDeposits(definition, tile, deposits)).filter(
    (d) => !d.inUse,
  );
  const deposit = options.find((d) => depositKey(d) === chosenKey) ?? options[0] ?? null;

  const placement = validatePlacement(
    {
      definition,
      tile: { ...tile, terrainId: world.terrainAt(tile.x, tile.y) ?? '' },
      tileOccupied: false,
      chosenDeposit: deposit,
      deposits,
      rivalCapitals: game.worldBuildings.flatMap((b) => {
        const effects = buildingDefinition(b.buildingType)?.effects;
        return effects && b.ownerId !== playerId && b.status === 'active'
          ? [{ x: b.x, y: b.y, protectionRadius: effects.protectionRadius }]
          : [];
      }),
    },
    definitions,
  );
  const profile = productionProfile(definitions, definition, deposit);
  const free = game.freeConstructions.includes(definition.id);
  const { cost, durationMinutes } = definition.construction;
  const affordable = free || Object.entries(cost).every(([id, n]) => (game.balances[id] ?? 0) >= n);

  return (
    <li className={placement.ok ? 'build-option' : 'build-option unavailable'}>
      <div className="build-heading">
        <strong>{definition.name}</strong>
        <span className="muted">
          {free ? 'Instant' : formatDuration(minutesToMs(durationMinutes))}
        </span>
      </div>
      {!placement.ok ? (
        <p className="muted">{placement.message}</p>
      ) : (
        <>
          <p className="muted">{definition.description}</p>
          {options.length > 1 && deposit && (
            <label>
              Deposit
              <select value={depositKey(deposit)} onChange={(e) => setChosenKey(e.target.value)}>
                {options.map((d) => (
                  <option key={depositKey(d)} value={depositKey(d)}>
                    {resourceName(d.resourceId)}, {gradeName(d.abundanceGradeId).toLowerCase()}
                    {(d.x !== tile.x || d.y !== tile.y) && ` at (${d.x}, ${d.y})`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {profile && (
            <p className="note">
              {profile.ratePerHour} {resourceName(profile.assetId).toLowerCase()}/hour, stores{' '}
              {profile.capacity}
            </p>
          )}
          <div className="build-footer">
            {free ? (
              <span className="grade-rich">Your first is free</span>
            ) : (
              <AmountList amounts={cost} balances={game.balances} />
            )}
            <button
              type="button"
              disabled={busy || !affordable}
              title={affordable ? undefined : 'Not enough resources'}
              onClick={() =>
                run(() =>
                  game.build({
                    buildingType: definition.id,
                    ...tile,
                    ...(deposit && {
                      deposit: { x: deposit.x, y: deposit.y, resourceId: deposit.resourceId },
                    }),
                  }),
                )
              }
            >
              {free ? 'Found' : 'Build'}
            </button>
          </div>
          {error && <p className="form-error">{error}</p>}
        </>
      )}
    </li>
  );
}

const bestFirst = <T extends PositionedDeposit>(definition: BuildingDefinition, deposits: T[]) =>
  [...deposits].sort(
    (a, b) =>
      (productionProfile(definitions, definition, b)?.ratePerHour ?? 0) -
      (productionProfile(definitions, definition, a)?.ratePerHour ?? 0),
  );
