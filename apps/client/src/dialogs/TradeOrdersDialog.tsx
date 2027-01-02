import { useState } from 'react';
import { isOrderable, quoteOrder } from '@vanguard/game-engine';
import type { OwnedBuilding, TradeOrder } from '@vanguard/shared';
import { AssetIcon } from '../components/Assets';
import { assetName, buildingName, definitions } from '../game/definitions';
import { formatDuration } from '../game/format';
import { usePlay, useRealNow } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Group, Segmented } from '../ui/controls';
import { Dialog } from '../ui/Window';

/** Goods that can be ordered, those that the market trades in first. */
const ORDERABLE = [...definitions.resources.values(), ...definitions.items.values()]
  .filter((a) => isOrderable(definitions, a.id))
  .map((a) => a.id);

/** How often an order can be posted; an empty value means once. */
const REPEATS = [
  ['', 'Once'],
  ['1', 'Every hour'],
  ['4', 'Every 4 hours'],
  ['12', 'Every 12 hours'],
  ['24', 'Every day'],
] as const;

/** The standing orders of a trading post (spec 10.7). */
export function TradeOrdersDialog({ buildingId }: { buildingId: string }) {
  const { game } = usePlay();
  const { setDialog } = useUi();
  const building = game.ownBuildings.find((b) => b.id === buildingId);
  const posted = building && definitions.buildings.get(building.buildingType)?.tradeOrders;
  if (!building || !posted) return null;
  const orders = game.tradeOrders.filter((o) => o.buildingId === buildingId);
  return (
    <Dialog
      title={`Trade orders: ${building.name ?? buildingName(building.buildingType)}`}
      hint={`An order puts up an offer that anyone can accept, for ${definitions.config.trade.orderHours / 24} days at a time. The market fills the offer of a commodity at its own price, once that is as good as yours. What you buy arrives here and is collected like production. What you sell is taken from the store that the post draws from.`}
      onClose={() => setDialog(null)}
    >
      {orders.length > 0 ? (
        <ul className="cards">
          {orders.map((o) => (
            <Order key={o.id} order={o} />
          ))}
        </ul>
      ) : (
        <p className="muted">It has no orders.</p>
      )}
      {orders.length < posted.max ? (
        <NewOrder building={building} capacity={posted.capacity} />
      ) : (
        <p className="muted">It can have {posted.max} orders at once.</p>
      )}
    </Dialog>
  );
}

const describe = (o: Pick<TradeOrder, 'side' | 'assetId' | 'quantity' | 'price'>) =>
  `${o.side === 'buy' ? 'Buy' : 'Sell'} ${o.quantity.toLocaleString()} ${assetName(o.assetId).toLowerCase()} for ${o.price.toLocaleString()} coins`;

function Order({ order }: { order: TradeOrder }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const now = useRealNow();
  const wait = order.nextPostAt ? Date.parse(order.nextPostAt) - now : null;
  return (
    <li className="tile-card">
      <header className="between">
        <strong className="with-icon">
          <AssetIcon id={order.assetId} />
          {describe(order)}
        </strong>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => run(() => game.removeTradeOrder(order.id))}
        >
          Remove
        </button>
      </header>
      <p className="muted">
        {order.repeatHours === null ? 'Once' : `Every ${order.repeatHours} h`}
        {order.listed ? ', on offer now' : ', not on offer'}
        {!order.listed && wait !== null && wait > 0 && `, due in ${formatDuration(wait)}`}
      </p>
      {order.problem && !order.listed && <p className="warn">{order.problem}</p>}
      <Failure message={error} />
    </li>
  );
}

function NewOrder({ building, capacity }: { building: OwnedBuilding; capacity: number }) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [assetId, setAssetId] = useState(ORDERABLE[0]!);
  const [quantity, setQuantity] = useState('100');
  const [price, setPrice] = useState('');
  const [repeat, setRepeat] = useState('');

  const amount = Number(quantity);
  const listing = game.market.find((l) => l.assetId === assetId);
  const commodity = definitions.resources.get(assetId)?.market;
  // What the market would want or give at this moment.
  const quote =
    listing && commodity && amount > 0
      ? quoteOrder(
          commodity,
          definitions.config.market,
          listing,
          { side, quantity: amount, taxPercent: game.marketTaxPercent },
          listing.stock,
        )
      : null;

  return (
    <Group title="New order">
      <form
        className="tile-card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await game.addTradeOrder({
              buildingId: building.id,
              side,
              assetId,
              quantity: amount,
              price: Number(price),
              ...(repeat && { repeatHours: Number(repeat) }),
            });
            setPrice('');
          });
        }}
      >
        <Segmented
          label="Buy or sell"
          value={side}
          options={[
            { id: 'buy', label: 'Buy' },
            { id: 'sell', label: 'Sell' },
          ]}
          onChange={setSide}
        />
        <div className="fields">
          <label className="field">
            Goods
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              {ORDERABLE.map((id) => (
                <option key={id} value={id}>
                  {assetName(id)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            How many
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={side === 'buy' ? capacity : undefined}
              step={1}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <label className="field">
            {side === 'buy' ? 'Coins to pay, at most' : 'Coins to get, at least'}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <label className="field">
            Post it
            <select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
              {REPEATS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {quote?.ok && (
          <p className="muted">
            The market would {side === 'buy' ? 'ask' : 'give'} {quote.total.toLocaleString()} coins
            for this now.
          </p>
        )}
        <Failure message={error} />
        <div className="row end">
          <button type="submit" className="btn primary" disabled={busy}>
            Add order
          </button>
        </div>
      </form>
    </Group>
  );
}
