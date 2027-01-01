import { useState } from 'react';
import { purchaseCost, saleProceeds } from '@vanguard/game-engine';
import type { MarketListing } from '@vanguard/shared';
import { AccountSelect } from '../components/AccountSelect';
import { AssetIcon } from '../components/Assets';
import { StoreSelect } from '../components/StoreSelect';
import { COINS } from '../game/bank';
import { definitions, resourceName } from '../game/definitions';
import { storesOf } from '../game/stores';
import { hasBank } from '../game/trades';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Hint, Segmented } from '../ui/controls';
import { Quantity } from '../ui/Quantity';

const formatPrice = (price: number) =>
  price.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** The commodities market: prices and stock, and an order for what is selected. */
export function MarketTab() {
  const { game } = usePlay();
  const { item, setItem } = useUi();
  const allowed = hasBank(game.ownBuildings);
  const listing = game.market.find((l) => l.assetId === item) ?? game.market[0];
  return (
    <div className="market">
      <div>
        <div className="between">
          <span className="with-icon">
            <AssetIcon id={COINS} />
            <strong className="number">{game.coins.toLocaleString()}</strong> coins to spend
          </span>
          <Hint label="About the market">
            The more the market has of something, the less it pays. It only sells what players have
            sold to it. Coins are paid into and out of the account that you choose.
          </Hint>
        </div>
        <table className="data-table selectable">
          <thead>
            <tr>
              <th>Commodity</th>
              <th className="numeric">You have</th>
              <th className="numeric">Sell</th>
              <th className="numeric">Buy</th>
              <th className="numeric">Stock</th>
            </tr>
          </thead>
          <tbody>
            {game.market.map((l) => (
              <tr
                key={l.assetId}
                className={l === listing ? 'selected' : undefined}
                onClick={() => setItem(l.assetId)}
              >
                <td>
                  <button type="button" className="link" aria-pressed={l === listing}>
                    <AssetIcon id={l.assetId} />
                    {resourceName(l.assetId)}
                  </button>
                </td>
                <td className="numeric">{(game.purse[l.assetId] ?? 0).toLocaleString()}</td>
                <td className="numeric">{formatPrice(l.sellPrice)}</td>
                <td className="numeric">{l.buyPrice === null ? '–' : formatPrice(l.buyPrice)}</td>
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

function Order({ listing, allowed }: { listing: MarketListing; allowed: boolean }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const { assetId, stock } = listing;
  const stores = storesOf(game.balances, game.ownBuildings);
  const [side, setSide] = useState<'sell' | 'buy'>('sell');
  // Out of the store that has the most of it, to begin with.
  const [storeId, setStoreId] = useState(
    () => stores.reduce((a, b) => ((b.goods[assetId] ?? 0) > (a.goods[assetId] ?? 0) ? b : a)).id,
  );
  const [wanted, setWanted] = useState(0);
  const name = resourceName(assetId);
  const store = stores.find((s) => s.id === storeId) ?? stores[0]!;
  const held = store.goods[assetId] ?? 0;
  const terms = { ...definitions.config.market, spread: game.marketSpread };
  const commodity = definitions.resources.get(assetId)?.market;
  if (!commodity) return null;

  const most = side === 'sell' ? held : Math.min(stock, store.freeSpace ?? Infinity);
  const quantity = Math.min(wanted, most);
  const total =
    quantity < 1
      ? 0
      : side === 'sell'
        ? saleProceeds(commodity, terms, stock, quantity)
        : purchaseCost(commodity, terms, stock, quantity);
  const problem = !allowed
    ? 'You need a finished, undamaged bank to buy or sell.'
    : most < 1
      ? side === 'sell'
        ? 'There is none in this store.'
        : stock < 1
          ? 'The market has none.'
          : 'This store is full.'
      : side === 'buy' && total > game.coins
        ? 'There are not enough coins in the account that pays.'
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
        <StoreSelect
          label={side === 'sell' ? 'Out of' : 'Into'}
          stores={stores}
          value={store.id}
          amountOf={assetId}
          onChange={setStoreId}
        />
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
