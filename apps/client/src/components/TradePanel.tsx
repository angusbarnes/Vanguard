import { useEffect, useState } from 'react';
import type { GameClock } from '@vanguard/game-engine';
import type { PlayerSummary, Trade } from '@vanguard/shared';
import { fetchPlayers } from '../api/trades';
import type { TileCoordinate } from '../game/bridge';
import { formatDuration, formatRealTime } from '../game/format';
import { placeName, storesOf } from '../game/stores';
import {
  garrisons,
  hasTradingPost,
  sourcesOf,
  suggestSources,
  unitHolders,
  unitsIn,
  type Typed,
} from '../game/trades';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { useGameTime } from '../state/useGameTime';
import { AmountInputs } from './AmountInputs';
import { Panel } from './Panel';
import { PlayerMark } from './PlayerName';
import { StoreSelect } from './StoreSelect';
import { TradeOfferForm } from './TradeOfferForm';
import { TradeSideList } from './TradeSides';

const STATUS_LABEL: Record<Trade['status'], string> = {
  open: 'Open',
  accepted: 'Accepted',
  declined: 'Declined',
  cancelled: 'Cancelled',
  expired: 'Expired',
  void: 'Void',
};

/** Offers to and from other players, and the listings that anyone can accept. */
export function TradePanel({
  game,
  playerId,
  onShowTile,
  onClose,
}: {
  game: GameState;
  playerId: string;
  onShowTile: (tile: TileCoordinate) => void;
  onClose: () => void;
}) {
  const { clock, trades } = game;
  const [players, setPlayers] = useState<readonly PlayerSummary[]>([]);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    // Again when the form is opened: someone may have built a trading post since.
    fetchPlayers()
      .then((r) => setPlayers(r.players))
      .catch(console.warn);
  }, [writing]);

  const canTrade = hasTradingPost(game.ownBuildings);
  const open = trades.filter((t) => t.status === 'open');
  const incoming = open.filter((t) => t.recipient?.id === playerId);
  const listings = open.filter((t) => !t.recipient && t.seller.id !== playerId);
  const outgoing = open.filter((t) => t.seller.id === playerId);
  const past = trades.filter((t) => t.status !== 'open');

  return (
    <Panel title="Trade" onClose={onClose}>
      {!canTrade && (
        <p className="warn">
          You need a finished, undamaged trading post to offer or accept a trade.
        </p>
      )}
      {incoming.length > 0 && <h3>Offered to you</h3>}
      {clock &&
        incoming.map((t) => (
          <IncomingOffer
            key={t.id}
            trade={t}
            game={game}
            clock={clock}
            canTrade={canTrade}
            onShowTile={onShowTile}
          />
        ))}
      <h3>Open listings</h3>
      {listings.length === 0 && <p className="muted">Nobody else has listed anything.</p>}
      {clock &&
        listings.map((t) => (
          <IncomingOffer
            key={t.id}
            trade={t}
            game={game}
            clock={clock}
            canTrade={canTrade}
            onShowTile={onShowTile}
          />
        ))}
      {outgoing.length > 0 && <h3>Your offers</h3>}
      {clock &&
        outgoing.map((t) => (
          <OwnOffer key={t.id} trade={t} game={game} clock={clock} onShowTile={onShowTile} />
        ))}

      <h3>New offer</h3>
      {writing ? (
        <TradeOfferForm game={game} players={players} onSent={() => setWriting(false)} />
      ) : (
        <button type="button" disabled={!canTrade} onClick={() => setWriting(true)}>
          Make an offer
        </button>
      )}

      {past.length > 0 && <h3>Past offers</h3>}
      {past.map((t) => {
        const mine = t.seller.id === playerId;
        const other = mine ? t.recipient : t.seller;
        return (
          <details key={t.id} className="trade-past">
            <summary>
              {STATUS_LABEL[t.status]}: {mine ? 'to' : 'from'} {other?.name ?? 'anyone'}
              <span className="muted">
                {' '}
                {t.closedAt && formatRealTime(game.timeline, t.closedAt)}
              </span>
            </summary>
            {t.closedReason && <p className="muted">{t.closedReason}</p>}
            <p className="muted">{mine ? 'You gave' : `${other?.name} gave`}</p>
            <TradeSideList side={t.offered} onShowTile={onShowTile} />
            <p className="muted">{mine ? `${other?.name ?? 'They'} gave` : 'You gave'}</p>
            <TradeSideList side={t.requested} onShowTile={onShowTile} />
          </details>
        );
      })}
    </Panel>
  );
}

function TimeLeft({ trade, clock }: { trade: Trade; clock: GameClock }) {
  const now = useGameTime(clock);
  const left = Date.parse(trade.expiresAt) - now;
  return <span className="muted">{left > 0 ? `${formatDuration(left)} left` : 'Expiring…'}</span>;
}

function OwnOffer({
  trade,
  game,
  clock,
  onShowTile,
}: {
  trade: Trade;
  game: GameState;
  clock: GameClock;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const { busy, error, run } = useCommand();
  return (
    <div className="build-option trade-card">
      <div className="build-heading">
        <strong>
          {trade.recipient ? (
            <>
              To <PlayerMark colour={trade.recipient.colour} />
              {trade.recipient.name}
            </>
          ) : (
            'Open to anyone'
          )}
        </strong>
        <TimeLeft trade={trade} clock={clock} />
      </div>
      <p className="muted">You give</p>
      <TradeSideList side={trade.offered} onShowTile={onShowTile} />
      <p className="muted">You ask</p>
      <TradeSideList side={trade.requested} onShowTile={onShowTile} />
      <button
        type="button"
        disabled={busy}
        onClick={() => run(() => game.closeOffer(trade.id, 'cancel'))}
      >
        Cancel
      </button>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

function IncomingOffer({
  trade,
  game,
  clock,
  canTrade,
  onShowTile,
}: {
  trade: Trade;
  game: GameState;
  clock: GameClock;
  canTrade: boolean;
  onShowTile: (tile: TileCoordinate) => void;
}) {
  const { busy, error, run } = useCommand();
  const wanted = trade.requested.units;
  const wantsUnits = Object.keys(wanted).length > 0;
  const bringsUnits = Object.keys(trade.offered.units).length > 0;
  const holders = unitHolders(game.ownBuildings).filter((b) =>
    Object.keys(unitsIn(b)).some((id) => wanted[id]),
  );
  const homes = garrisons(game.ownBuildings).filter(
    (b) => !trade.requested.buildings.some((r) => r.id === b.id),
  );
  const [typed, setTyped] = useState<Readonly<Record<string, Typed>>>(() =>
    Object.fromEntries(
      Object.entries(suggestSources(wanted, holders)).map(([id, units]) => [
        id,
        Object.fromEntries(Object.entries(units).map(([unit, n]) => [unit, String(n)])),
      ]),
    ),
  );
  const [receiveAt, setReceiveAt] = useState('');
  const [goodsFrom, setGoodsFrom] = useState('');
  const [goodsTo, setGoodsTo] = useState('');
  const stores = storesOf(game.balances, game.ownBuildings);
  const from = stores.find((s) => s.id === goodsFrom) ?? stores[0]!;
  const bringsGoods = Object.keys(trade.offered.goods).length + trade.offered.trophies.length > 0;
  const wantsGoods = Object.keys(trade.requested.goods).length > 0;
  const chosen = sourcesOf(typed);
  const enough =
    chosen.valid &&
    Object.keys({ ...wanted, ...chosen.total }).every(
      (id) => (wanted[id] ?? 0) === (chosen.total[id] ?? 0),
    );
  const home = homes.find((b) => b.id === receiveAt) ?? homes[0];
  const goodsShort = Object.entries(trade.requested.goods).some(
    ([id, n]) => (from.goods[id] ?? 0) < n,
  );
  const blocked = !canTrade || goodsShort || !enough || (bringsUnits && !home);

  return (
    <div className="build-option trade-card">
      <div className="build-heading">
        <strong>
          From <PlayerMark colour={trade.seller.colour} />
          {trade.seller.name}
        </strong>
        <TimeLeft trade={trade} clock={clock} />
      </div>
      <p className="muted">You get</p>
      <TradeSideList side={trade.offered} onShowTile={onShowTile} />
      <p className="muted">You give</p>
      <TradeSideList side={trade.requested} onShowTile={onShowTile} />

      {bringsGoods && (
        <>
          {trade.goodsFrom && (
            <p className="muted">The goods leave from {placeName(trade.goodsFrom)} by convoy.</p>
          )}
          <StoreSelect label="Send them to" stores={stores} value={goodsTo} onChange={setGoodsTo} />
        </>
      )}
      {wantsGoods && (
        <StoreSelect
          label="You pay out of"
          stores={stores}
          value={from.id}
          onChange={setGoodsFrom}
        />
      )}
      {wantsUnits && (
        <>
          <p>Choose where the units come from. They march to the other player.</p>
          {holders.map((b) => (
            <div key={b.id}>
              <p className="muted">From {placeName(b)}</p>
              <AmountInputs
                ids={Object.keys(unitsIn(b)).filter((id) => wanted[id])}
                held={unitsIn(b)}
                values={typed[b.id] ?? {}}
                onChange={(values) => setTyped((all) => ({ ...all, [b.id]: values }))}
              />
            </div>
          ))}
          {!enough && <p className="warn">Choose exactly the units that are asked for.</p>}
        </>
      )}
      {bringsUnits &&
        (home ? (
          <label>
            Their units march to
            <select value={home.id} onChange={(e) => setReceiveAt(e.target.value)}>
              {homes.map((b) => (
                <option key={b.id} value={b.id}>
                  {placeName(b)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="warn">You need a garrison for the units to march to.</p>
        ))}
      {goodsShort && <p className="warn">There is not enough for this in the {from.name}.</p>}
      <div className="build-footer">
        {trade.recipient && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => game.closeOffer(trade.id, 'decline'))}
          >
            Decline
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={busy || blocked}
          onClick={() =>
            run(() =>
              game.acceptOffer(trade.id, {
                unitsFrom: chosen.sources,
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
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
