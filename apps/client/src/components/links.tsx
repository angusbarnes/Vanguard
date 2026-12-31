import type { Army, Convoy, PublicBuilding } from '@vanguard/shared';
import { formatTile } from '../game/armies';
import { armyFrame, CONVOY_FRAME } from '../game/assets/manifest';
import { playerColour } from '../game/colours';
import { buildingName } from '../game/definitions';
import { useUi } from '../state/ui';
import { AssetIcon } from './Assets';

/** Things on the map by name. Pressing one selects it, and shows where it is. */

/** The picture of an army on the map: its size and the colour of its owner. */
export const ArmyIcon = ({ army, size }: { army: Army; size: number }) => (
  <AssetIcon id={armyFrame(army.size)} size={size} colour={playerColour(army.ownerColour)} />
);

export const ConvoyIcon = ({ convoy, size }: { convoy: Convoy; size: number }) => (
  <AssetIcon id={CONVOY_FRAME} size={size} colour={playerColour(convoy.ownerColour)} />
);

export function BuildingLink({
  building: b,
}: {
  building: Pick<PublicBuilding, 'buildingType' | 'name' | 'x' | 'y'>;
}) {
  const { showTile } = useUi();
  return (
    <button type="button" className="link" onClick={() => showTile({ x: b.x, y: b.y })}>
      <AssetIcon id={b.buildingType} size={16} />
      {b.name ?? buildingName(b.buildingType)} {formatTile(b)}
    </button>
  );
}

export function ArmyLink({ army }: { army: Army }) {
  const { showArmy } = useUi();
  return (
    <button type="button" className="link" onClick={() => showArmy(army.id)}>
      <ArmyIcon army={army} size={16} />
      {army.name}
      {!army.units && ` (${army.ownerName})`}
    </button>
  );
}
