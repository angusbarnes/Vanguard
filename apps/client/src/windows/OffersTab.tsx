import { useState } from 'react';
import type { OwnedBuilding, Trade, TradeSideView } from '@vanguard/shared';
import { AccountSelect } from '../components/AccountSelect';
import { PlayerMark } from '../components/PlayerName';
import { StoreSelect } from '../components/StoreSelect';
import { splitCoins } from '../game/bank';
import { assetName, buildingName } from '../game/definitions';
import { formatTile } from '../game/armies';
import { formatDuration, formatRealTime } from '../game/format';
import { placeName, storesOf } from '../game/stores';
import {
  garrisons,
  hasTradingPost,
  missingUnits,
  sourcesFor,
  unitHolders,
  unitsIn,
} from '../game/trades';
import { usePlay, useRealNow } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Empty, Failure, Group } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Slot } from '../ui/Slot';

/** Offers to and from the player, and what anyone can accept. */
export function OffersTab() {
  const { game, playerId } = usePlay();
  const { open } = useUi();
  const canTrade = hasTradingPost(game.ownBuildings);
  const offers = game.trades.filter((t) => t.status === 'open');
  const incoming = offers.filter((t) => t.recipient?.id === playerId);
  const listings = offers.filter((t) => !t.recipient && t.seller.id !== playerId);
  const outgoing = offers.filter((t) => t.seller.id === playerId);
  return (
    <>
      {!canTrade && (
        <div className="notice">
          <span className="warn">
            You need a finished, undamaged trading post to offer or accept a trade.
          </span>
        </div>
      )}
      {offers.length === 0 && (
        <Empty icon="trade">
          Nobody offers anything now.
          <button type="button" className="btn primary" onClick={() => open('trade', 'new')}>
            Make an offer
          </button>
        </Empty>
      )}
      {incoming.length > 0 && (
        <Group title="For you">
          {incoming.map((t) => (
            <IncomingOffer key={t.id} trade={t} canTrade={canTrade} />
          ))}
        </Group>
      )}
      {listings.length > 0 && (
        <Group title="Open to anyone">
          {listings.map((t) => (
            <IncomingOffer key={t.id} trade={t} canTrade={canTrade} />
          ))}
        </Group>
      )}
      {outgoing.length > 0 && (
        <Group title="Yours">
          {outgoing.map((t) => (
            <OwnOffer key={t.id} trade={t} />
          ))}
        </Group>
      )}
    </>
  );
}

function TimeLeft({ trade }: { trade: Trade }) {
  const left = Date.parse(trade.expiresAt) - useRealNow();
  return (
    <span className="with-icon number muted">
      <Icon name="clock" size={14} />
      {left > 0 ? formatDuration(left) : 'expiring…'}
    </span>
  );
}

/** The two sides of a trade, what the player gets on the left. */
function Exchange({
  gets,
  gives,
  past = false,
}: {
  gets: TradeSideView;
  gives: TradeSideView;
  past?: boolean;
}) {
  return (
    <div className="exchange-sides">
      <SideOfTrade title={past ? 'You got' : 'You get'} side={gets} />
      <Icon name="swap" size={20} />
      <SideOfTrade title={past ? 'You gave' : 'You give'} side={gives} />
    </div>
  );
}

function SideOfTrade({ title, side }: { title: string; side: TradeSideView }) {
  const { showTile } = useUi();
  const amounts = [...Object.entries(side.goods), ...Object.entries(side.units)];
  const nothing = amounts.length + side.buildings.length + side.trophies.length === 0;
  return (
    <div>
      <h4>{title}</h4>
      <div className="slot-grid">
        {amounts.map(([id, n]) => (
          <Slot key={id} id={id} name={assetName(id)} count={n} />
        ))}
        {side.buildings.map((b) => (
          <Slot
            key={b.id}
            id={b.buildingType}
            name={b.name ?? buildingName(b.buildingType)}
            hint={`At ${formatTile(b)}, with everything inside. Press to see it.`}
            onClick={() => showTile({ x: b.x, y: b.y })}
          />
        ))}
        {side.trophies.map((t) => (
          <Slot
            key={t.instanceId}
            id={t.assetId}
            name={t.properties.battleName}
            hint={t.properties.summary}
          />
        ))}
      </div>
      {nothing && <p className="muted">Nothing</p>}
    </div>
  );
}

function OwnOffer({ trade }: { trade: Trade }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  return (
    <article className="tile-card">
      <header className="between">
        <strong>
          {trade.recipient ? (
            <>
              To <PlayerMark colour={trade.recipient.colour} />
              {trade.recipient.name}
            </>
          ) : (
            'To anyone'
          )}
        </strong>
        <TimeLeft trade={trade} />
      </header>
      <Exchange gets={trade.requested} gives={trade.offered} />
      <Failure message={error} />
      <div className="row end">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => run(() => game.closeOffer(trade.id, 'cancel'))}
        >
          Withdraw
        </button>
      </div>
    </article>
  );
}

function IncomingOffer({ trade, canTrade }: { trade: Trade; canTrade: boolean }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const [receiveAt, setReceiveAt] = useState('');
  const [goodsFrom, setGoodsFrom] = useState('');
  const [goodsTo, setGoodsTo] = useState('');
  const [firstFrom, setFirstFrom] = useState('');
  const wanted = trade.requested.units;
  const wantsUnits = Object.keys(wanted).length > 0;
  const bringsUnits = Object.keys(trade.offered.units).length > 0;
  const brought = splitCoins(trade.offered.goods);
  const asked = splitCoins(trade.requested.goods);
  const bringsGoods = Object.keys(brought.goods).length + trade.offered.trophies.length > 0;
  const wantsGoods = Object.keys(asked.goods).length > 0;

  const holders = unitHolders(game.ownBuildings).filter((b) =>
    Object.keys(unitsIn(b)).some((id) => wanted[id]),
  );
  const sources = sourcesFor(wanted, holders, firstFrom);
  const homes = garrisons(game.ownBuildings).filter(
    (b) => !trade.requested.buildings.some((r) => r.id === b.id),
  );
  const home = homes.find((b) => b.id === receiveAt) ?? homes[0];
  const stores = storesOf(game.balances, game.ownBuildings);
  const from = stores.find((s) => s.id === goodsFrom) ?? stores[0]!;
  const problem = !canTrade
    ? 'You need a trading post that works.'
    : asked.coins > game.coins
      ? 'There are not enough coins in the account that pays.'
      : Object.entries(asked.goods).some(([id, n]) => (from.goods[id] ?? 0) < n)
        ? `There is not enough for this in the ${from.name}.`
        : missingUnits(wanted, sources)
          ? 'You do not have these units in your buildings.'
          : bringsUnits && !home
            ? 'You need a garrison for their units to march to.'
            : null;
  return (
    <article className="tile-card">
      <header className="between">
        <strong>
          From <PlayerMark colour={trade.seller.colour} />
          {trade.seller.name}
        </strong>
        <TimeLeft trade={trade} />
      </header>
      <Exchange gets={trade.offered} gives={trade.requested} />
      {canTrade && (
        <div className="fields">
          {bringsGoods && (
            <StoreSelect
              label="Send the goods to"
              stores={stores}
              value={goodsTo}
              onChange={setGoodsTo}
            />
          )}
          {wantsGoods && (
            <StoreSelect
              label="Goods out of"
              stores={stores}
              value={from.id}
              onChange={setGoodsFrom}
            />
          )}
          {asked.coins + brought.coins > 0 && <AccountSelect income={asked.coins === 0} />}
          {wantsUnits && (
            <PlaceSelect
              label="Take units first from"
              places={holders}
              value={firstFrom}
              onChange={setFirstFrom}
            />
          )}
          {bringsUnits && (
            <PlaceSelect
              label="Their units march to"
              places={homes}
              value={home?.id ?? ''}
              onChange={setReceiveAt}
            />
          )}
        </div>
      )}
      {trade.goodsFrom && bringsGoods && (
        <p className="muted">The goods leave from {placeName(trade.goodsFrom)} by convoy.</p>
      )}
      {problem && <p className="warn">{problem}</p>}
      <Failure message={error} />
      <div className="row end">
        {trade.recipient && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => run(() => game.closeOffer(trade.id, 'decline'))}
          >
            Decline
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={busy || problem !== null}
          onClick={() =>
            run(() =>
              game.acceptOffer(trade.id, {
                unitsFrom: sources,
                ...(wantsGoods && from.id && { goodsFrom: from.id }),
                ...(bringsGoods && goodsTo && { goodsTo }),
                ...(bringsUnits && home && { receiveAt: home.id }),
              }),
            )
          }
        >
          Accept
        </button>
      </div>
    </article>
  );
}

/** Chooses one of the player's buildings, if there is a choice. */
export function PlaceSelect({
  label,
  places,
  value,
  onChange,
}: {
  label: string;
  places: readonly OwnedBuilding[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (places.length < 2) return null;
  return (
    <label className="field">
      {label}
      <select value={value || places[0]?.id} onChange={(e) => onChange(e.target.value)}>
        {places.map((b) => (
          <option key={b.id} value={b.id}>
            {placeName(b)}
          </option>
        ))}
      </select>
    </label>
  );
}

const STATUS_LABEL: Record<Trade['status'], string> = {
  open: 'Open',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Withdrawn',
  expired: 'Expired',
  void: 'Void',
};

/** How earlier offers ended. */
export function PastOffersTab() {
  const { game, playerId } = usePlay();
  const past = game.trades.filter((t) => t.status !== 'open');
  if (past.length === 0) return <Empty icon="history">No offer has been closed yet.</Empty>;
  return (
    <ul className="cards">
      {past.map((t) => {
        const mine = t.seller.id === playerId;
        const other = mine ? t.recipient : t.seller;
        return (
          <li key={t.id} className="tile-card">
            <header className="between">
              <strong>
                <span className={`tag ${t.status === 'accepted' ? 'good' : ''}`}>
                  {STATUS_LABEL[t.status]}
                </span>{' '}
                {mine ? 'to' : 'from'} {other?.name ?? 'anyone'}
              </strong>
              <span className="muted">
                {t.closedAt && formatRealTime(game.timeline, t.closedAt)}
              </span>
            </header>
            {t.closedReason && <p className="muted">{t.closedReason}</p>}
            <Exchange
              gets={mine ? t.requested : t.offered}
              gives={mine ? t.offered : t.requested}
              past={t.status === 'accepted'}
            />
          </li>
        );
      })}
    </ul>
  );
}
