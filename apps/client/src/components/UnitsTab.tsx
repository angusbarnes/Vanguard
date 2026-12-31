import { splitContents } from '@vanguard/game-engine';
import type { TileCoordinate } from '../game/bridge';
import { totalOf } from '../game/contents';
import { buildingDefinition, definitions } from '../game/definitions';
import type { GameState } from '../state/useGame';
import { ownArmies } from '../game/armies';
import { ArmyLink } from './ArmyParts';
import { AmountList, AssetIcon } from './Assets';
import { BuildingLink } from './BuildingLink';

/** The player's forces: totals with their strengths, then where they are. */
export function UnitsTab({
  game,
  onShowTile,
  onShowArmy,
}: {
  game: GameState;
  onShowArmy: (id: string) => void;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const locations = game.ownBuildings
    .map((building) => ({ building, units: splitContents(definitions, building.contents).units }))
    .filter(({ building, units }) => {
      const isGarrison = buildingDefinition(building.buildingType)?.garrison;
      return isGarrison || totalOf(units) > 0;
    });
  const armies = ownArmies(game.armies);
  const totals: Record<string, number> = {};
  for (const { units } of [...locations, ...armies]) {
    for (const [id, n] of Object.entries(units)) totals[id] = (totals[id] ?? 0) + n;
  }
  return (
    <>
      <p className="muted">Attack is given against soldiers / against armour.</p>
      <table className="data-table">
        <thead>
          <tr>
            <th>Unit</th>
            <th className="numeric">Owned</th>
            <th className="numeric" title="Attack against soldiers / against armour">
              Attack
            </th>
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
              <td className="numeric">
                {u.attack.soft} / {u.attack.armoured}
              </td>
              <td className="numeric">{u.defence}</td>
              <td className="numeric">{u.health}</td>
              <td className="numeric">{u.mobility}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Where they are</h3>
      {locations.length + armies.length === 0 ? (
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
            {armies.map(({ army, units }) => (
              <tr key={army.id}>
                <td>
                  <ArmyLink army={army} own onShowArmy={onShowArmy} />
                </td>
                <td>
                  <AmountList amounts={units} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
