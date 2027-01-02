import { useRef, useState } from 'react';
import { quoteOrder, roomFor } from '@vanguard/game-engine';
import type { MarketListing, MarketResponse } from '@vanguard/shared';
import { AccountSelect } from '../components/AccountSelect';
import { AssetIcon } from '../components/Assets';
import { PriceChart } from '../components/PriceChart';
import { StoreSelect } from '../components/StoreSelect';
import { takers } from '../game/stores';
import { COINS } from '../game/bank';
import { definitions, resourceName } from '../game/definitions';
import { formatChange, formatPrice } from '../game/format';
import { hasBank } from '../game/trades';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Hint, Segmented } from '../ui/controls';
import { Quantity } from '../ui/Quantity';

/** How the price moved in a real day. The sign says it as well as the colour. */
function Change({
  listing: { sellPrice, dayAgo },
}: {
  listing: MarketResponse['listings'][number];
}) {
  if (dayAgo === null) return '–';
  const text = formatChange(sellPrice / dayAgo - 1);
  const tone = text.startsWith('+') ? 'up' : text.startsWith('−') ? 'down' : undefined;
  return <span className={tone}>{text}</span>;
}

/** The commodities market: prices and stock, and an order for what is selected. */
export function MarketTab() {
  const { game } = usePlay();
  const { item, setItem } = useUi();
  const allowed = hasBank(game.ownBuildings);
  const top = useRef<HTMLDivElement>(null);
  const listing = game.market.find((l) => l.assetId === item) ?? game.market[0];
  return (
    <div className="market">
      <div>
        <div ref={top} className="between">
          <span className="with-icon">
            <AssetIcon id={COINS} />
            <strong className="number">{game.coins.toLocaleString()}</strong> coins to spend
          </span>
          <Hint label="About the market">
            Prices move every five minutes, with the rest of the world. Selling pushes a price down
            at once, buying pushes it up, and either wears off over some days. The market asks a
            little more than it pays. It has what players sold to it and what merchants bring.
          </Hint>
        </div>
        {listing && <PriceChart listing={listing} />}
        <table className="data-table selectable">
          <thead>
            <tr>
              <th>Commodity</th>
              <th className="numeric held">You have</th>
              <th className="numeric">Sell</th>
              <th className="numeric">Buy</th>
              <th className="numeric">24 h</th>
              <th className="numeric">Stock</th>
            </tr>
          </thead>
          <tbody>
            {game.market.map((l) => (
              <tr
                key={l.assetId}
                className={l === listing ? 'selected' : undefined}
                onClick={() => {
                  setItem(l.assetId);
                  // On a phone, the chart and the order are above the list.
                  top.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                }}
              >
                <td>
                  <button type="button" className="link" aria-pressed={l === listing}>
                    <AssetIcon id={l.assetId} />
                    {resourceName(l.assetId)}
                  </button>
                </td>
                <td className="numeric held">{(game.holdings[l.assetId] ?? 0).toLocaleString()}</td>
                <td className="numeric">{formatPrice(l.sellPrice)}</td>
                <td className="numeric">{l.buyPrice === null ? '–' : formatPrice(l.buyPrice)}</td>
                <td className="numeric">
                  <Change listing={l} />
                </td>
                <td className="numeric">{l.stock.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {listing && <Order key={listing.assetId} listing={listing} allowed={allowed} />}
    </div>
  );
}

/** Leaves it to the game: out of whichever store holds the most of it. */
const LARGEST = 'largest';

function Order({ listing, allowed }: { listing: MarketListing; allowed: boolean }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const { assetId, stock } = listing;
  const stores = game.stores;
  const [side, setSide] = useState<'sell' | 'buy'>('sell');
  const [from, setFrom] = useState(LARGEST);
  const [into, setInto] = useState(
    () => stores.reduce((a, b) => ((b.goods[assetId] ?? 0) > (a.goods[assetId] ?? 0) ? b : a)).id,
  );
  const [wanted, setWanted] = useState(0);
  const name = resourceName(assetId);
  const largest = stores.reduce((a, b) =>
    (b.goods[assetId] ?? 0) > (a.goods[assetId] ?? 0) ? b : a,
  );
  // Only stores that have some of it can be sold out of.
  const sources = stores.filter((s) => (s.goods[assetId] ?? 0) > 0);
  const source = sources.find((s) => s.id === from) ?? largest;
  const target = stores.find((s) => s.id === into) ?? stores[0]!;
  const store = side === 'sell' ? source : target.lootOnly ? stores[0]! : target;
  const held = store.goods[assetId] ?? 0;
  const terms = definitions.config.market;
  const commodity = definitions.resources.get(assetId)?.market;
  if (!commodity) return null;

  const most = side === 'sell' ? held : Math.min(stock, roomFor(store.room, assetId));
  const quantity = Math.min(wanted, most);
  const quote =
    quantity < 1
      ? null
      : quoteOrder(
          commodity,
          terms,
          listing,
          { side, quantity, taxPercent: game.marketTaxPercent },
          stock,
        );
  const total = quote?.ok ? quote.total : 0;
  const tax = quote?.ok ? quote.tax : 0;
  const problem = !allowed
    ? 'You need a finished, undamaged bank to buy or sell.'
    : most < 1
      ? side === 'sell'
        ? 'You have none of it in any store.'
        : stock < 1
          ? 'The market has none.'
          : 'There is no room for it in this store.'
      : side === 'buy' && total > game.coins
        ? 'There are not enough coins where you pay from.'
        : side === 'sell' && quantity > 0 && total === 0
          ? 'So little is not worth a single coin.'
          : null;
  return (
    <form
      className="order"
      aria-label={`Order: ${name}`}
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const paid = await game.placeOrder({
            side,
            assetId,
            quantity,
            ...(store.id && { warehouseId: store.id }),
            limit: total,
          });
          setWanted(0);
          game.notify(
            `${side === 'sell' ? 'Sold' : 'Bought'} ${quantity.toLocaleString()} ${name.toLowerCase()} for ${paid.toLocaleString()} coins.`,
          );
        });
      }}
    >
      <h3 className="with-icon">
        <AssetIcon id={assetId} size={32} />
        {name}
      </h3>
      <Segmented
        label="Sell or buy"
        value={side}
        options={[
          { id: 'sell', label: 'Sell' },
          { id: 'buy', label: 'Buy' },
        ]}
        onChange={(next) => {
          setSide(next);
          setWanted(0);
        }}
      />
      <div className="fields">
        {side === 'sell' ? (
          sources.length > 0 && (
            <StoreSelect
              label="Out of"
              stores={sources}
              value={sources.some((s) => s.id === from) ? from : LARGEST}
              amountOf={assetId}
              first={{ id: LARGEST, label: `Largest store: ${largest.name}` }}
              onChange={setFrom}
            />
          )
        ) : (
          <StoreSelect
            label="Into"
            stores={takers(stores)}
            value={store.id}
            amountOf={assetId}
            onChange={setInto}
          />
        )}
        <AccountSelect income={side === 'sell'} />
      </div>
      <Quantity label={name} value={quantity} max={most} onChange={setWanted} />
      <p className="between order-total">
        <span>{side === 'sell' ? 'You get' : 'You pay'}</span>
        <span className="with-icon number">
          <AssetIcon id={COINS} />
          {total.toLocaleString()}
        </span>
      </p>
      {tax > 0 && (
        <p className="muted">
          {side === 'sell' ? 'After' : 'With'} {tax.toLocaleString()} market tax (
          {game.marketTaxPercent}%)
        </p>
      )}
      {problem && <p className="warn">{problem}</p>}
      <Failure message={error} />
      <button
        type="submit"
        className="btn primary"
        disabled={busy || quantity < 1 || problem !== null}
      >
        {side === 'sell' ? 'Sell' : 'Buy'} {quantity > 0 && quantity.toLocaleString()}
      </button>
    </form>
  );
}
