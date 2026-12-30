import type { PublicBuilding } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { buildingName } from '../game/definitions';
import { AssetIcon } from './Assets';

/** A building by name and place; selecting it shows it on the map. */
export function BuildingLink({
  building: b,
  onShowTile,
}: {
  building: PublicBuilding;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  return (
    <button type="button" className="link amount" onClick={() => onShowTile({ x: b.x, y: b.y })}>
      <AssetIcon id={b.buildingType} size={24} />
      {b.name ?? buildingName(b.buildingType)} ({b.x}, {b.y})
    </button>
  );
}
