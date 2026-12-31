import type { GameClock } from '@vanguard/game-engine';
import type { OwnedBuilding } from '@vanguard/shared';
import { buildingDefinition } from '../game/definitions';
import { formatDuration } from '../game/format';
import {
  capitalsOf,
  convoyTime,
  goodsIn,
  isServedBy,
  placeName,
  warehousesOf,
} from '../game/stores';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountList } from './Assets';
import { CargoForm, type Destination } from './CargoForm';

/** What is in a warehouse, what it does by itself, and moving things in and out. */
export function WarehouseDetails({
  building,
  game,
  clock,
}: {
  building: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}) {
  const now = useGameTime(clock);
  const { busy, error, run } = useCommand();
  const storage = buildingDefinition(building.buildingType)?.storage;
  if (!storage) return null;
  const goods = goodsIn(building);
  const trophies = game.trophies.filter((t) => t.buildingId === building.id);
  const free = building.freeSpace ?? 0;
  const served = capitalsOf(game.ownBuildings).some((c) => isServedBy(c, building));
  const settings = [
    { key: 'autoCollect', label: 'Collect from', on: building.autoCollect },
    { key: 'autoSupply', label: 'Supply', on: building.autoSupply },
  ] as const;
  return (
    <>
      <p>
        {(storage.capacity - free).toLocaleString()} / {storage.capacity.toLocaleString()} goods,
        with those on their way here
      </p>
      <progress max={storage.capacity} value={storage.capacity - free} />
      {Object.keys(goods).length + trophies.length === 0 ? (
        <p className="muted">It is empty.</p>
      ) : (
        <AmountList amounts={goods} />
      )}
      {trophies.length > 0 && (
        <p className="muted">
          {trophies.length} {trophies.length === 1 ? 'trophy' : 'trophies'}
        </p>
      )}
      {settings.map(({ key, label, on }) => (
        <label key={key} className="check-line">
          <input
            type="checkbox"
            checked={on}
            disabled={busy}
            onChange={(e) => {
              const { checked } = e.target;
              void run(() => game.setLogistics(building.id, { [key]: checked }));
            }}
          />
          {label} buildings within {storage.radius} tiles
        </label>
      ))}
      {building.damagedAt && (
        <p className="warn">It does neither until it is repaired. Its goods can still be used.</p>
      )}
      {error && <p className="form-error">{error}</p>}
      <details>
        <summary>Send goods from here</summary>
        <CargoForm
          goods={goods}
          trophies={trophies}
          destinations={destinationsFrom(building, game, now)}
        />
      </details>
      {served && (
        <details>
          <summary>Store goods from the main inventory</summary>
          <CargoForm
            goods={game.balances}
            trophies={game.trophies.filter((t) => t.buildingId === null)}
            destinations={[intoWarehouse(building, game, 'This warehouse, at once')]}
          />
        </details>
      )}
    </>
  );
}

/** Sends goods from the main inventory, by way of a capital. */
export function CapitalConvoys({
  capital,
  game,
  clock,
}: {
  capital: OwnedBuilding;
  game: GameState;
  clock: GameClock;
}) {
  const destinations = destinationsFrom(capital, game, useGameTime(clock));
  if (destinations.length === 0) return null;
  return (
    <details>
      <summary>Send goods to a warehouse</summary>
      <CargoForm
        goods={game.balances}
        trophies={game.trophies.filter((t) => t.buildingId === null)}
        destinations={destinations}
      />
    </details>
  );
}

const intoWarehouse = (
  warehouse: OwnedBuilding,
  game: GameState,
  label = `${placeName(warehouse)}, at once`,
): Destination => ({
  key: warehouse.id,
  label,
  freeSpace: warehouse.freeSpace,
  verb: 'Move',
  send: (cargo) => game.moveStock(warehouse.id, { direction: 'in', ...cargo }),
});

/** Every store that goods can go to from a warehouse or capital, the nearest first. */
function destinationsFrom(from: OwnedBuilding, game: GameState, now: number): Destination[] {
  const time = (to: OwnedBuilding) => convoyTime(game, from, to, now);
  const capitals = capitalsOf(game.ownBuildings);
  const fromCapital = capitals.some((c) => c.id === from.id);
  const byConvoy = (to: OwnedBuilding, name: string): Destination => ({
    key: to.id,
    label: `${name}, ${formatDuration(time(to))} by convoy`,
    freeSpace: to.freeSpace,
    verb: 'Send a convoy',
    send: (cargo) => game.sendConvoy({ fromBuildingId: from.id, toBuildingId: to.id, ...cargo }),
  });
  const nearestFirst = (all: OwnedBuilding[]) =>
    all.filter((b) => b.id !== from.id).sort((a, b) => time(a) - time(b));

  const warehouses = nearestFirst(warehousesOf(game.ownBuildings)).map((w) =>
    fromCapital && capitals.some((c) => isServedBy(c, w))
      ? intoWarehouse(w, game)
      : byConvoy(w, placeName(w)),
  );
  if (fromCapital) return warehouses;
  if (capitals.some((c) => isServedBy(c, from))) {
    const byHand: Destination = {
      key: 'main',
      label: 'Main inventory, at once',
      freeSpace: null,
      verb: 'Move',
      send: (cargo) => game.moveStock(from.id, { direction: 'out', ...cargo }),
    };
    return [byHand, ...warehouses];
  }
  const nearest = nearestFirst(capitals)[0];
  return nearest
    ? [byConvoy(nearest, `Main inventory at ${placeName(nearest)}`), ...warehouses]
    : warehouses;
}
