import { splitContents } from '@vanguard/game-engine';
import type { TileCoordinate } from '../game/bridge';
import { totalOf } from '../game/contents';
import { buildingDefinition, definitions } from '../game/definitions';
import type { GameState } from '../state/useGame';
import { AmountList, AssetIcon } from './Assets';
import { BuildingLink } from './BuildingLink';

/** The player's forces: totals with their strengths, then where they are. */
export function UnitsTab({
  game,
  onShowTile,
}: {
  game: GameState;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const locations = game.ownBuildings
    .map((building) => ({ building, units: splitContents(definitions, building.contents).units }))
    .filter(({ building, units }) => {
      const isGarrison = buildingDefinition(building.buildingType)?.garrison;
      return isGarrison || totalOf(units) > 0;
    });
  const totals: Record<string, number> = {};
  for (const { units } of locations) {
    for (const [id, n] of Object.entries(units)) totals[id] = (totals[id] ?? 0) + n;
  }
  return (
    <>
      <table className="data-table">
        <thead>
          <tr>
            <th>Unit</th>
            <th className="numeric">Owned</th>
            <th className="numeric">Attack</th>
            <th className="numeric">Defence</th>
            <th className="numeric">Health</th>
            <th className="numeric">Speed</th>
          </tr>
        </thead>
        <tbody>
          {[...definitions.units.values()].map((u) => (
            <tr key={u.id} title={u.description}>
              <td>
                <span className="amount">
                  <AssetIcon id={u.id} />
                  {u.name}
                </span>
              </td>
              <td className="numeric">{(totals[u.id] ?? 0).toLocaleString()}</td>
              <td className="numeric">{u.attack}</td>
              <td className="numeric">{u.defence}</td>
              <td className="numeric">{u.health}</td>
              <td className="numeric">{u.mobility}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Where they are</h3>
      {locations.length === 0 ? (
        <p className="muted">Build a barracks to recruit and house soldiers.</p>
      ) : (
        <table className="data-table">
          <tbody>
            {locations.map(({ building, units }) => (
              <tr key={building.id}>
                <td>
                  <BuildingLink building={building} onShowTile={onShowTile} />
                </td>
                <td>
                  {totalOf(units) > 0 ? (
                    <AmountList amounts={units} />
                  ) : (
                    <span className="muted">Empty</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
