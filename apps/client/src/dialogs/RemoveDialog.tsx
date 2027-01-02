import { paidFor, salvageOf } from '@vanguard/game-engine';
import type { AssetAmounts, OwnedBuilding } from '@vanguard/shared';
import { AmountList } from '../components/Assets';
import { contentsNow, totalOf } from '../game/contents';
import { assetName, buildingDefinition, buildingName, definitions } from '../game/definitions';
import { formatAmounts } from '../game/format';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure } from '../ui/controls';
import { Dialog } from '../ui/Window';

/** Confirms cancelling a construction, or taking a finished building down (spec 7.8). */
export function RemoveDialog({ buildingId }: { buildingId: string }) {
  const { game } = usePlay();
  const { setDialog } = useUi();
  const building = game.ownBuildings.find((b) => b.id === buildingId);
  return building && <Confirm building={building} onClose={() => setDialog(null)} />;
}

function Confirm({ building, onClose }: { building: OwnedBuilding; onClose: () => void }) {
  const { game } = usePlay();
  const { deselect } = useUi();
  const now = useNow();
  const { busy, error, run } = useCommand();
  const definition = buildingDefinition(building.buildingType);
  if (!definition) return null;
  const name = building.name ?? buildingName(building.buildingType);
  const cancel = building.status === 'under_construction';
  const { goods, units } = contentsNow(building, now);
  const salvage = cancel ? null : salvageOf(definitions, definition, building.paidCost);
  const back: AssetAmounts = salvage ? salvage.refund : paidFor(definition, building.paidCost);
  const blocked =
    totalOf(units) > 0
      ? 'Move the units out of it first.'
      : definition.storage && totalOf(goods) > 0
        ? 'Move the goods out of it first.'
        : null;
  const onlyFreeOne =
    !cancel &&
    definition.construction.freeFirst &&
    game.ownBuildings.filter((b) => b.buildingType === building.buildingType).length === 1;
  const title = cancel ? 'Cancel construction' : 'Take down';

  const confirm = () =>
    run(async () => {
      const result = await game.removeBuilding(building.id, cancel ? 'cancel' : 'dismantle');
      const got = { ...result.goods, ...(result.coins > 0 && { coins: result.coins }) };
      const what = totalOf(got) > 0 ? ` You got back ${formatAmounts(got)}.` : '';
      game.notify(`The ${name} is gone.${what}`);
      onClose();
      deselect();
    });

  return (
    <Dialog
      title={`${title}: ${name}`}
      onClose={onClose}
      footer={
        <>
          <div className="dialog-summary">
            <Failure message={error} />
            {blocked && <span className="warn">{blocked}</span>}
          </div>
          <button type="button" className="btn" onClick={onClose}>
            Keep it
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={busy || blocked !== null}
            onClick={confirm}
          >
            {title}
          </button>
        </>
      }
    >
      {totalOf(back) > 0 ? (
        <>
          <p>{cancel ? 'You get back everything you paid:' : 'You get back part of it:'}</p>
          <AmountList amounts={back} />
        </>
      ) : (
        <p>It cost nothing, so there are no materials to get back.</p>
      )}
      {salvage &&
        Object.entries(salvage.yields).map(([id, { min, max }]) => (
          <p key={id}>
            Between {min.toLocaleString('en')} and {max.toLocaleString('en')}{' '}
            {assetName(id).toLowerCase()} from the rubble.
          </p>
        ))}
      {!cancel && !definition.storage && totalOf(goods) > 0 && (
        <p>What it holds comes back to your stores.</p>
      )}
      {!cancel && building.job && <p className="warn">What it is making now is lost.</p>}
      {definition.bank && !cancel && <p>Money in it moves to its owners' own accounts.</p>}
      {onlyFreeOne && (
        <p className="warn">
          This is your only {definition.name.toLowerCase()}. A new one will not be free.
        </p>
      )}
      {!cancel && <p className="muted">It is gone at once, and this cannot be undone.</p>}
    </Dialog>
  );
}
