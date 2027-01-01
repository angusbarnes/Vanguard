import type { Convoy } from '@vanguard/shared';
import { ConvoyLoad, ConvoyProgress, convoyTitle, destinationOf } from '../components/ConvoyParts';
import { ArmyLink, ConvoyIcon } from '../components/links';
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
  const escorts = game.armies.filter((a) => a.escortingConvoyId === convoy.id);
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
        own ? (
          escorts.length === 0 && (
            <Action
              icon="shield"
              label="Escort"
              title="Send an army to protect it"
              onClick={() =>
                setDialog({ kind: 'mission', mission: { type: 'escort', convoyId: convoy.id } })
              }
            />
          )
        ) : (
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
      {escorts.map((army) => (
        <p key={army.id}>
          Escorted by <ArmyLink army={army} />
        </p>
      ))}
      {own && convoy.scheduleId && (
        <p className="muted">It leaves again and again, on a schedule.</p>
      )}
      {safeFor > 0 && (
        <p className="muted">
          Cannot be raided for {formatDuration(safeFor)}, after the last raid.
        </p>
      )}
    </Card>
  );
}
