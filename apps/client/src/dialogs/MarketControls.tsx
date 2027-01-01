import { useEffect, useState } from 'react';
import type { AdminMarketResponse, UpdateCommodityRequest } from '@vanguard/shared';
import { fetchAdminMarket, updateCommodity } from '../api/bank';
import { AssetIcon } from '../components/Assets';
import { resourceName } from '../game/definitions';
import { formatPrice } from '../game/format';
import { usePlay } from '../state/play';
import { useCommand } from '../state/useCommand';
import { Failure, Group } from '../ui/controls';

type Commodity = AdminMarketResponse['commodities'][number];

/** Without the tail that binary fractions have. */
const percent = (fraction: number) => String(Number((fraction * 100).toFixed(6)));

/** What an admin can do to the market: one commodity at a time (spec 22.6). */
export function MarketControls() {
  const { game } = usePlay();
  const { error, run } = useCommand();
  const [commodities, setCommodities] = useState<readonly Commodity[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  // Again with every step and order.
  const { market } = game;
  useEffect(() => {
    let cancelled = false;
    void run(async () => {
      const r = await fetchAdminMarket();
      if (!cancelled) setCommodities(r.commodities);
    });
    return () => {
      cancelled = true;
    };
  }, [run, market]);
  const commodity = commodities.find((c) => c.assetId === chosen);
  return (
    <Group
      title="Market"
      hint="What the market pays for one. The normal price follows the season. A target replaces it: the price covers half of the way there each day, before what players do to it. Choose a commodity to change it."
    >
      <Failure message={error} />
      <table className="data-table selectable">
        <thead>
          <tr>
            <th>Commodity</th>
            <th className="numeric">Price</th>
            <th className="numeric">Normal</th>
            <th className="numeric">Target</th>
            <th className="numeric">Spread</th>
            <th className="numeric">Stock</th>
            <th className="numeric">Normal stock</th>
          </tr>
        </thead>
        <tbody>
          {commodities.map((c) => (
            <tr
              key={c.assetId}
              className={c === commodity ? 'selected' : undefined}
              onClick={() => setChosen(c.assetId)}
            >
              <td>
                <button type="button" className="link" aria-pressed={c === commodity}>
                  <AssetIcon id={c.assetId} />
                  {resourceName(c.assetId)}
                </button>
              </td>
              <td className="numeric">{formatPrice(c.sellPrice)}</td>
              <td className="numeric">{formatPrice(c.normalPrice)}</td>
              <td className="numeric">{c.target === null ? '–' : formatPrice(c.target)}</td>
              <td className="numeric">{percent(c.spread)}%</td>
              <td className="numeric">{c.stock.toLocaleString()}</td>
              <td className="numeric">{c.normalStock.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {commodity && (
        <CommodityForm key={commodity.assetId} commodity={commodity} onSaved={setCommodities} />
      )}
    </Group>
  );
}

function CommodityForm({
  commodity,
  onSaved,
}: {
  commodity: Commodity;
  onSaved: (commodities: readonly Commodity[]) => void;
}) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const { assetId, defaultSpread } = commodity;
  const toDraft = (c: Commodity) => ({
    price: '',
    target: c.target === null ? '' : c.target.toFixed(2),
    spread: c.spread === defaultSpread ? '' : percent(c.spread),
    stock: '',
  });
  const [before, setBefore] = useState(() => toDraft(commodity));
  const [draft, setDraft] = useState(before);
  const [reason, setReason] = useState('');
  const changes: UpdateCommodityRequest['changes'] = {
    ...(draft.price && { price: Number(draft.price) }),
    ...(draft.target !== before.target && { target: draft.target ? Number(draft.target) : null }),
    ...(draft.spread !== before.spread && {
      spread: draft.spread ? Number(draft.spread) / 100 : null,
    }),
    ...(draft.stock && { stock: Number(draft.stock) }),
  };
  const field = (key: keyof typeof draft, label: string, note: string, min?: number) => (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        step={key === 'stock' ? 1 : 'any'}
        value={draft[key]}
        onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      />
      <small>{note}</small>
    </label>
  );
  return (
    <form
      className="tile-card"
      aria-label={`Change ${resourceName(assetId)}`}
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const { commodities } = await updateCommodity(assetId, { changes, reason });
          onSaved(commodities);
          const saved = toDraft(commodities.find((c) => c.assetId === assetId)!);
          setBefore(saved);
          setDraft(saved);
          setReason('');
          game.notify(`The market for ${resourceName(assetId).toLowerCase()} is changed.`);
        });
      }}
    >
      <strong>{resourceName(assetId)}</strong>
      <div className="fields">
        {field('price', 'Set the price', 'At once; it drifts on from there', 0.01)}
        {field('target', 'Target price', 'Empty for the normal price', 0.01)}
        {field('spread', 'Spread, %', `Normally ${percent(defaultSpread)}%`, 0)}
        {field('stock', 'Add to stock', 'Negative to remove')}
        <ReasonField value={reason} onChange={setReason} />
      </div>
      <Failure message={error} />
      <div className="row end">
        <button
          type="submit"
          className="btn primary"
          disabled={busy || Object.keys(changes).length === 0}
        >
          Change
        </button>
      </div>
    </form>
  );
}

/** Every change by an admin needs one. */
export const ReasonField = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) => (
  <label className="field">
    Reason
    <input
      type="text"
      required
      minLength={3}
      maxLength={500}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
    <small>Kept with the change</small>
  </label>
);
