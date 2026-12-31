import { useState } from 'react';
import {
  productionProfile,
  unmetRequirement,
  validatePlacement,
  workableDeposits,
} from '@vanguard/game-engine';
import type { BuildingDefinition, DepositRef, PositionedDeposit } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { buildingDefinition, definitions, gradeName, resourceName } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import type { WorldMapData } from '../game/map/WorldMapData';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AmountList, AssetIcon } from './Assets';
import { BuilderStatus } from './Projects';

interface BuildMenuProps {
  tile: TileCoordinate;
  world: WorldMapData;
  game: GameState;
  playerId: string;
}

/** What can be built on an empty tile, and why not. */
export function BuildMenu(props: BuildMenuProps) {
  const standing = {
    research: new Set(props.game.research?.completed.map((c) => c.researchId)),
    buildings: props.game.ownBuildings.map((b) => ({
      type: b.buildingType,
      finished: b.status === 'active',
      population: b.population,
    })),
  };
  const plans = [...definitions.buildings.values()].map((definition) => {
    const placement = planPlacement(definition, props);
    // Where it cannot stand at all, that is the more useful thing to say.
    const unmet = placement.result.ok && unmetRequirement(definitions, definition, standing);
    return {
      definition,
      deposits: placement.deposits,
      refusal: unmet ? unmet.message : placement.result.ok ? null : placement.result.message,
    };
  });
  const possible = plans.filter((p) => p.refusal === null);
  const impossible = plans.filter((p) => p.refusal !== null);
  return (
    <>
      {props.game.clock && <BuilderStatus game={props.game} clock={props.game.clock} />}
      <ul className="build-menu">
        {possible.map(({ definition, deposits }) => (
          <BuildOption key={definition.id} definition={definition} options={deposits} {...props} />
        ))}
      </ul>
      {impossible.length > 0 && (
        <details className="not-possible" open={possible.length === 0}>
          <summary>Not possible here ({impossible.length})</summary>
          <ul className="build-menu">
            {impossible.map(({ definition, refusal }) => (
              <li key={definition.id}>
                <span className="amount">
                  <AssetIcon id={definition.id} />
                  {definition.name}
                </span>
                <span className="muted">{refusal}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const depositKey = (d: DepositRef) => `${d.x},${d.y},${d.resourceId}`;

/** Checks the placement rules, and lists the free deposits the building could work, best first. */
function planPlacement(
  definition: BuildingDefinition,
  { tile, world, game, playerId }: BuildMenuProps,
) {
  // Rival lumbermills are not known to be using a deposit; the server will say so.
  const inUse = new Set(game.ownBuildings.map((b) => b.deposit && depositKey(b.deposit)));
  const nearby = world
    .depositsNear(tile.x, tile.y, definition.placement.deposit?.range ?? 0)
    .map((d) => ({ ...d, inUse: inUse.has(depositKey(d)) }));
  const deposits = bestFirst(definition, workableDeposits(definition, tile, nearby)).filter(
    (d) => !d.inUse,
  );
  const result = validatePlacement(
    {
      definition,
      tile: { ...tile, terrainId: world.terrainAt(tile.x, tile.y) ?? '' },
      tileOccupied: false,
      chosenDeposit: deposits[0] ?? null,
      deposits: nearby,
      rivalCapitals: game.worldBuildings.flatMap((b) => {
        const effects = buildingDefinition(b.buildingType)?.effects;
        return effects && b.ownerId !== playerId && b.status === 'active'
          ? [{ x: b.x, y: b.y, protectionRadius: effects.protectionRadius }]
          : [];
      }),
    },
    definitions,
  );
  return { result, deposits };
}

function BuildOption({
  definition,
  options,
  tile,
  game,
}: BuildMenuProps & {
  definition: BuildingDefinition;
  options: (PositionedDeposit & { inUse: boolean })[];
}) {
  const { busy, error, run } = useCommand();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const deposit = options.find((d) => depositKey(d) === chosenKey) ?? options[0] ?? null;
  const profile = productionProfile(definitions, definition, { deposit });
  const free = game.freeConstructions.includes(definition.id);
  const { cost, durationMinutes } = definition.construction;
  const affordable = free || Object.entries(cost).every(([id, n]) => (game.purse[id] ?? 0) >= n);

  return (
    <li className="build-option">
      <div className="build-heading">
        <span className="amount">
          <AssetIcon id={definition.id} size={24} />
          <strong>{definition.name}</strong>
        </span>
        <span className="muted">
          {free ? 'Instant' : formatDuration(minutesToMs(durationMinutes))}
        </span>
      </div>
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
      {definition.housesBuilders && (
        <p className="note">
          Houses {definition.housesBuilders} more{' '}
          {definition.housesBuilders === 1 ? 'builder' : 'builders'}
          {definition.peopleRequired && `, once ${definition.peopleRequired} people run it`}
        </p>
      )}
      {definition.storage && (
        <p className="note">
          Stores {definition.storage.capacity.toLocaleString()} goods, and can collect from and
          supply buildings within {definition.storage.radius} tiles
        </p>
      )}
      {definition.trading && <p className="note">Opens trade with other players</p>}
      {definition.market && <p className="note">Opens the commodities market</p>}
      {definition.housing && <p className="note">Room for {definition.housing.capacity} people</p>}
      {definition.cover && (
        <p className="note">Your armies beside it take {definition.cover}% less damage</p>
      )}
      {definition.guns && (
        <p className="note">
          Fires {definition.guns.range} tiles, every {definition.guns.everyMinutes} minutes
          {definition.guns.needsGarrison && ', with soldiers in or beside it'}
          {definition.guns.shells > 0 && `, ${definition.guns.shells} shell a volley`}
        </p>
      )}
      <div className="build-footer">
        {free ? (
          <span className="grade-rich">Your first is free</span>
        ) : (
          <AmountList amounts={cost} balances={game.purse} />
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
    </li>
  );
}

const bestFirst = <T extends PositionedDeposit>(definition: BuildingDefinition, deposits: T[]) =>
  [...deposits].sort(
    (a, b) =>
      (productionProfile(definitions, definition, { deposit: b })?.ratePerHour ?? 0) -
      (productionProfile(definitions, definition, { deposit: a })?.ratePerHour ?? 0),
  );
