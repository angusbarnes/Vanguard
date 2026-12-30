import type { GameState } from '../state/useGame';
import { ownArmies } from '../game/armies';
import { definitions } from '../game/definitions';
import { ArmyLink, ArmyStatus } from './ArmyParts';
import { AmountList } from './Assets';
import { Panel } from './Panel';

/** The player's armies: what they are made of and what they are doing. */
export function MilitaryPanel({
  game,
  onShowArmy,
  onClose,
}: {
  game: GameState;
  onShowArmy: (id: string) => void;
  onClose: () => void;
}) {
  const { clock } = game;
  const own = ownArmies(game.armies);
  return (
    <Panel title="Military" onClose={onClose}>
      {own.length === 0 ? (
        <p className="muted">
          You have no armies. Recruit soldiers at a barracks, then select it on the map to send them
          out.
        </p>
      ) : (
        <>
          <p className="muted">
            {own.length} of {definitions.config.army.maxPerPlayer} armies
          </p>
          <table className="data-table">
            <tbody>
              {own.map(({ army, units }) => (
                <tr key={army.id}>
                  <td>
                    <ArmyLink army={army} own onShowArmy={onShowArmy} />
                  </td>
                  <td>
                    <AmountList amounts={units} />
                  </td>
                  <td>{clock && <ArmyStatus army={army} clock={clock} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Panel>
  );
}
