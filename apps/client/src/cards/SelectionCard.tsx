import { armyPosition, formatTile, tileOf } from '../game/armies';
import type { TileCoordinate } from '../game/bridge';
import { definitions, gradeDefinition, gradeName, resourceName } from '../game/definitions';
import { ArmyIcon } from '../components/links';
import { AssetIcon } from '../components/Assets';
import { useNow, usePlay } from '../state/play';
import { useUi, type Selection } from '../state/ui';
import { useKnownTile } from '../state/useWorld';
import { useBattle } from '../state/useBattle';
import { Group } from '../ui/controls';
import { ArmyCard } from './ArmyCard';
import { BattleCard } from './BattleCard';
import { BuildingCard } from './BuildingCard';
import { ConvoyCard } from './ConvoyCard';
import { TileCard } from './TileCard';

/** The card of whatever is selected on the map. */
export function SelectionCard({ selection }: { selection: NonNullable<Selection> }) {
  const { game } = usePlay();
  // From far away the place itself has to be asked for.
  useKnownTile('tile' in selection ? selection.tile : null);
  const battle = useBattle(game.battles, 'battleId' in selection ? selection.battleId : null);
  if ('armyId' in selection) {
    const army = game.armies.find((a) => a.id === selection.armyId);
    return army ? <ArmyCard key={army.id} army={army} /> : null;
  }
  if ('convoyId' in selection) {
    const convoy = game.convoys.find((c) => c.id === selection.convoyId);
    return convoy ? <ConvoyCard key={convoy.id} convoy={convoy} /> : null;
  }
  if ('battleId' in selection) return battle && <BattleCard key={battle.id} battle={battle} />;

  const { tile } = selection;
  const building = game.worldBuildings.find((b) => b.x === tile.x && b.y === tile.y);
  return building ? (
    <BuildingCard key={building.id} building={building} />
  ) : (
    <TileCard key={formatTile(tile)} tile={tile} />
  );
}

/** The armies on a tile. They often stand on top of each other, or on a building. */
export function ArmiesHere({ tile }: { tile: TileCoordinate }) {
  const { game } = usePlay();
  const { showArmy } = useUi();
  const now = useNow();
  const here = game.armies.filter((a) => {
    const at = tileOf(armyPosition(a, now));
    return at.x === tile.x && at.y === tile.y;
  });
  if (here.length === 0) return null;
  return (
    <Group title="Armies here">
      <ul className="lines">
        {here.map((army) => (
          <li key={army.id}>
            <button type="button" className="line" onClick={() => showArmy(army.id)}>
              <ArmyIcon army={army} size={32} />
              <span className="line-text">
                <span className="line-title">{army.name}</span>
                <span className="line-detail">
                  {army.units ? 'Yours' : army.ownerName}, {army.size.toLocaleString()} units
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Group>
  );
}

export function Deposits({ tile }: { tile: TileCoordinate }) {
  const { world } = usePlay();
  const deposits = world.depositsAt(tile.x, tile.y);
  if (deposits.length === 0) return null;
  return (
    <Group
      title="In the ground"
      hint={`How rich a deposit is decides how fast it is worked: ${[
        ...definitions.abundanceGrades.values(),
      ]
        .map((g) => `${g.name.toLowerCase()} ×${g.productionMultiplier}`)
        .join(', ')}.`}
    >
      <ul className="facts">
        {deposits.map((d) => (
          <li key={d.resourceId}>
            <AssetIcon id={d.resourceId} />
            <span>{resourceName(d.resourceId)}</span>
            <span className={`grade grade-${d.abundanceGradeId}`}>
              {gradeName(d.abundanceGradeId)} ×
              {gradeDefinition(d.abundanceGradeId)?.productionMultiplier}
            </span>
          </li>
        ))}
      </ul>
    </Group>
  );
}
