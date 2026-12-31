import type { Convoy } from '@vanguard/shared';
import { ConvoyLoad, ConvoyProgress, convoyTitle, destinationOf } from '../components/ConvoyParts';
import { ConvoyIcon } from '../components/links';
import { OwnedBy } from '../components/PlayerName';
import { assetName } from '../game/definitions';
import { formatDuration } from '../game/format';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Card } from '../ui/Card';
import { Action, Group } from '../ui/controls';
import { Slot } from '../ui/Slot';

/** The selected convoy. Those of other players can be raided. */
export function ConvoyCard({ convoy }: { convoy: Convoy }) {
  const { game, playerId } = usePlay();
  const { compact, deselect, setDialog } = useUi();
  const now = useNow();
  const own = convoy.ownerId === playerId;
  const overheard = own ? undefined : game.intelligence.convoys[convoy.id];
  const goods = overheard ?? convoy.goods;
  const safeFor = Date.parse(convoy.raidableFrom) - now;
  return (
    <Card
      label="Selected convoy"
      compact={compact}
      picture={<ConvoyIcon convoy={convoy} size={32} />}
      title={convoyTitle(convoy)}
      subtitle={
        <>
          <OwnedBy item={convoy} own={own} /> · to {destinationOf(convoy, game)}
        </>
      }
      status={<ConvoyProgress convoy={convoy} />}
      onClose={deselect}
      actions={
        !own && (
          <Action
            icon="swords"
            label="Raid"
            tone="danger"
            onClick={() =>
              setDialog({ kind: 'mission', mission: { type: 'raid', convoyId: convoy.id } })
            }
          />
        )
      }
    >
      <Group
        title="Carries"
        hint={
          own
            ? 'Armies of other players can raid it. An army of yours that goes with it has to be beaten first.'
            : 'What it carries is only known if one of your radio towers overhears it.'
        }
      >
        {goods ? (
          <div className="slot-grid">
            {Object.entries(goods).map(([id, n]) => (
              <Slot key={id} id={id} name={assetName(id)} count={n} />
            ))}
            {convoy.trophies?.map((t) => (
              <Slot key={t.instanceId} id={t.assetId} name={assetName(t.assetId)} />
            ))}
          </div>
        ) : (
          <p>
            <ConvoyLoad convoy={convoy} />
          </p>
        )}
      </Group>
      {safeFor > 0 && (
        <p className="muted">
          Cannot be raided for {formatDuration(safeFor)}, after the last raid.
        </p>
      )}
    </Card>
  );
}
