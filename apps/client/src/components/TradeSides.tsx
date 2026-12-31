import type { TradeSideView } from '@vanguard/shared';
import type { TileCoordinate } from '../game/bridge';
import { assetName, buildingName } from '../game/definitions';
import { AssetIcon } from './Assets';

/** Everything on one side of an offer. */
export function TradeSideList({
  side,
  onShowTile,
}: {
  side: TradeSideView;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const amounts = [...Object.entries(side.goods), ...Object.entries(side.units)];
  if (amounts.length + side.buildings.length + side.trophies.length === 0) {
    return <p className="muted">Nothing</p>;
  }
  return (
    <ul className="trade-side">
      {amounts.map(([id, n]) => (
        <li key={id} className="amount">
          <AssetIcon id={id} />
          {n.toLocaleString()} × {assetName(id)}
        </li>
      ))}
      {side.buildings.map((b) => (
        <li key={b.id}>
          <button type="button" className="link amount" onClick={() => onShowTile(b)}>
            <AssetIcon id={b.buildingType} size={24} />
            {b.name ?? buildingName(b.buildingType)} ({b.x}, {b.y})
          </button>
        </li>
      ))}
      {side.trophies.map((t) => (
        <li key={t.instanceId} className="amount" title={t.properties.summary}>
          <AssetIcon id={t.assetId} size={24} />
          {assetName(t.assetId)}: {t.properties.battleName}
        </li>
      ))}
    </ul>
  );
}
