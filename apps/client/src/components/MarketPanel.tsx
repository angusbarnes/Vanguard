import { useState } from 'react';
import { purchaseCost, saleProceeds } from '@vanguard/game-engine';
import type { MarketListing } from '@vanguard/shared';
import { definitions, resourceName } from '../game/definitions';
import { storesOf } from '../game/stores';
import { hasBank } from '../game/trades';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AssetIcon } from './Assets';
import { Panel } from './Panel';

const { market: TERMS } = definitions.config;

const formatPrice = (price: number) =>
  price.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** The commodities market: prices, what is in stock, and buying and selling. */
export function MarketPanel({ game, onClose }: { game: GameState; onClose: () => void }) {
  const [assetId, setAssetId] = useState<string | null>(null);
  const allowed = hasBank(game.ownBuildings);
  const listing = game.market.find((l) => l.assetId === assetId);
  return (
    <Panel title="Commodities market" onClose={onClose}>
      {!allowed && <p className="warn">You need a finished, undamaged bank to buy or sell.</p>}
      <p className="amount">
        <AssetIcon id={TERMS.currency} />
        {(game.balances[TERMS.currency] ?? 0).toLocaleString()} coins in the main inventory
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th>Commodity</th>
            <th className="numeric">You have</th>
            <th className="numeric">Sell at</th>
            <th className="numeric">Buy at</th>
            <th className="numeric">In stock</th>
          </tr>
        </thead>
        <tbody>
          {game.market.map((l) => (
            <tr key={l.assetId} className={l.assetId === assetId ? 'selected' : undefined}>
              <td>
                <button
                  type="button"
                  className="link amount"
                  aria-pressed={l.assetId === assetId}
                  onClick={() => setAssetId(l.assetId === assetId ? null : l.assetId)}
                >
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
      {listing ? (
        <OrderForm key={listing.assetId} listing={listing} game={game} allowed={allowed} />
      ) : (
        <p className="muted">
          Choose a commodity to trade in it. The more the market has of something, the less it pays.
          It only sells what players have sold to it.
        </p>
      )}
    </Panel>
  );
}

function OrderForm({
  listing,
  game,
  allowed,
}: {
  listing: MarketListing;
  game: GameState;
  allowed: boolean;
}) {
  const [side, setSide] = useState<'sell' | 'buy'>('sell');
  const [storeId, setStoreId] = useState('');
  const [text, setText] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useCommand();
  const { assetId, stock } = listing;
  const name = resourceName(assetId).toLowerCase();
  const stores = storesOf(game.balances, game.ownBuildings);
  const store = stores.find((s) => s.id === storeId) ?? stores[0]!;
  const held = store.goods[assetId] ?? 0;
  const coins = game.balances[TERMS.currency] ?? 0;
  const commodity = definitions.resources.get(assetId)?.market;
  if (!commodity) return null;

  const quantity = /^\d+$/.test(text) ? Number(text) : 0;
  const most = side === 'sell' ? held : Math.min(stock, store.freeSpace ?? Infinity);
  const possible = quantity >= 1 && quantity <= most;
  const total = !possible
    ? null
    : side === 'sell'
      ? saleProceeds(commodity, TERMS, stock, quantity)
      : purchaseCost(commodity, TERMS, stock, quantity);
  const problem =
    quantity > most
      ? side === 'sell'
        ? 'There is not that much in this store.'
        : quantity > stock
          ? 'The market does not have that much.'
          : 'There is no room for that much in this store.'
      : side === 'buy' && total !== null && total > coins
        ? 'You do not have enough coins.'
        : side === 'sell' && total === 0
          ? 'So little is not worth a single coin.'
          : null;
  const choose = (next: 'sell' | 'buy') => {
    setSide(next);
    setText('');
    setDone(null);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (total === null) return;
        void run(async () => {
          const paid = await game.placeOrder({
            side,
            assetId,
            quantity,
            ...(store.id && { warehouseId: store.id }),
            limit: total,
          });
          setText('');
          setDone(
            `${side === 'sell' ? 'Sold' : 'Bought'} ${quantity.toLocaleString()} ${name} for ${paid.toLocaleString()} coins.`,
          );
        });
      }}
    >
      <h3 className="amount">
        <AssetIcon id={assetId} />
        {resourceName(assetId)}
      </h3>
      <div className="build-footer" role="group" aria-label="Sell or buy">
        <button type="button" aria-pressed={side === 'sell'} onClick={() => choose('sell')}>
          Sell
        </button>
        <button type="button" aria-pressed={side === 'buy'} onClick={() => choose('buy')}>
          Buy
        </button>
      </div>
      <fieldset className="store-choice">
        <legend className="muted">{side === 'sell' ? 'Out of' : 'Into'}</legend>
        {stores.map((s) => (
          <label key={s.id} className="check-line">
            <input
              type="radio"
              name="store"
              checked={s.id === store.id}
              onChange={() => setStoreId(s.id)}
            />
            <span className="deposit-name">{s.name}</span>
            <span className="muted">
              {(s.goods[assetId] ?? 0).toLocaleString()}
              {side === 'buy' &&
                s.freeSpace !== null &&
                `, room for ${s.freeSpace.toLocaleString()}`}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="inline-form">
        <input
          type="number"
          min={1}
          max={Math.max(1, most)}
          placeholder="Quantity"
          aria-label={`Quantity of ${name}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setDone(null);
          }}
        />
        <button
          type="button"
          className="small"
          disabled={most < 1}
          onClick={() => setText(String(most))}
        >
          All {most.toLocaleString()}
        </button>
        <span className="hud-spacer" />
        <button
          type="submit"
          className="primary"
          disabled={busy || !allowed || total === null || problem !== null}
        >
          {side === 'sell' ? 'Sell' : 'Buy'}
          {total !== null && ` for ${total.toLocaleString()} coins`}
        </button>
      </div>
      {problem && <p className="warn">{problem}</p>}
      {done && <p className="note">{done}</p>}
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
