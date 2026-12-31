import { useState } from 'react';
import type { CreateTradeRequest, PlayerSummary } from '@vanguard/shared';
import { assetName, definitions, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';
import { placeName, storesOf } from '../game/stores';
import { amountsOf, garrisons, sourcesOf, unitHolders, unitsIn, type Typed } from '../game/trades';
import { useCommand } from '../state/useCommand';
import type { GameState } from '../state/useGame';
import { AmountInputs } from './AmountInputs';
import { StoreSelect } from './StoreSelect';

const GOODS = [...RESOURCE_IDS, ...ITEM_IDS];
const UNITS = [...definitions.units.keys()];

const toggled = (set: ReadonlySet<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

/** A list of things to tick, with their names. */
function Ticks({
  options,
  chosen,
  onChange,
}: {
  options: readonly { id: string; label: string }[];
  chosen: ReadonlySet<string>;
  onChange: (chosen: ReadonlySet<string>) => void;
}) {
  return (
    <ul className="trade-ticks">
      {options.map((o) => (
        <li key={o.id}>
          <label>
            <input
              type="checkbox"
              checked={chosen.has(o.id)}
              onChange={() => onChange(toggled(chosen, o.id))}
            />
            {o.label}
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Puts together an offer to one other player, or a listing that anyone can accept. */
export function TradeOfferForm({
  game,
  players,
  onSent,
}: {
  game: GameState;
  players: readonly PlayerSummary[];
  onSent: () => void;
}) {
  const [to, setTo] = useState('');
  const [hours, setHours] = useState(String(definitions.config.trade.defaultHours));
  const [giveGoods, setGiveGoods] = useState<Typed>({});
  const [giveUnits, setGiveUnits] = useState<Readonly<Record<string, Typed>>>({});
  const [giveBuildings, setGiveBuildings] = useState<ReadonlySet<string>>(new Set());
  const [giveTrophies, setGiveTrophies] = useState<ReadonlySet<string>>(new Set());
  const [askGoods, setAskGoods] = useState<Typed>({});
  const [askUnits, setAskUnits] = useState<Typed>({});
  const [askBuildings, setAskBuildings] = useState<ReadonlySet<string>>(new Set());
  const [receiveAt, setReceiveAt] = useState('');
  const [goodsFrom, setGoodsFrom] = useState('');
  const [goodsTo, setGoodsTo] = useState('');
  const { busy, error, run } = useCommand();

  const recipient = players.find((p) => p.id === to);
  const stores = storesOf(game.balances, game.ownBuildings);
  const from = stores.find((s) => s.id === goodsFrom) ?? stores[0]!;
  const trophies = game.trophies.filter((t) => (t.buildingId ?? '') === from.id);
  const holders = unitHolders(game.ownBuildings);
  const homes = garrisons(game.ownBuildings).filter((b) => !giveBuildings.has(b.id));
  const offeredGoods = amountsOf(giveGoods);
  const offeredUnits = sourcesOf(giveUnits);
  const wantedGoods = amountsOf(askGoods);
  const wantedUnits = amountsOf(askUnits);
  const needsHome = Object.keys(wantedUnits.amounts).length > 0;
  const home = homes.find((b) => b.id === receiveAt) ?? homes[0];
  const nothing =
    Object.keys(offeredGoods.amounts).length === 0 &&
    offeredUnits.sources.length === 0 &&
    giveBuildings.size === 0 &&
    giveTrophies.size === 0;
  const valid =
    offeredGoods.valid &&
    offeredUnits.valid &&
    wantedGoods.valid &&
    wantedUnits.valid &&
    /^\d+$/.test(hours) &&
    Number(hours) >= 1;
  const givesCapital = game.ownBuildings.some(
    (b) => giveBuildings.has(b.id) && definitions.buildings.get(b.buildingType)?.incomePerDay,
  );

  const submit = () => {
    const request: CreateTradeRequest = {
      ...(to && { toPlayerId: to }),
      ...(from.id && { goodsFrom: from.id }),
      ...(goodsTo && { goodsTo }),
      hours: Number(hours),
      offer: {
        goods: offeredGoods.amounts,
        units: offeredUnits.sources,
        buildingIds: [...giveBuildings],
        trophyIds: [...giveTrophies],
      },
      request: {
        goods: wantedGoods.amounts,
        units: wantedUnits.amounts,
        buildingIds: [...askBuildings],
      },
      ...(needsHome && home && { receiveAt: home.id }),
    };
    void run(async () => {
      await game.sendOffer(request);
      onSent();
    });
  };

  return (
    <form
      className="trade-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label>
        To
        <select
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setAskBuildings(new Set());
          }}
        >
          <option value="">Anyone (open listing)</option>
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.canTrade ? '' : ' (no trading post yet)'}
            </option>
          ))}
        </select>
      </label>

      <h3>You give</h3>
      <details>
        <summary>Resources and goods</summary>
        <StoreSelect
          label="Out of"
          stores={stores}
          value={from.id}
          onChange={(id) => {
            setGoodsFrom(id);
            setGiveGoods({});
            setGiveTrophies(new Set());
          }}
        />
        {GOODS.every((id) => !from.goods[id]) && <p className="muted">There is nothing here.</p>}
        <AmountInputs
          ids={GOODS.filter((id) => (from.goods[id] ?? 0) > 0)}
          held={from.goods}
          values={giveGoods}
          onChange={setGiveGoods}
        />
      </details>
      <details>
        <summary>Units</summary>
        {holders.length === 0 && <p className="muted">You have no units in any building.</p>}
        {holders.map((b) => (
          <div key={b.id}>
            <p className="muted">From {placeName(b)}</p>
            <AmountInputs
              ids={Object.keys(unitsIn(b))}
              held={unitsIn(b)}
              values={giveUnits[b.id] ?? {}}
              onChange={(values) => setGiveUnits((all) => ({ ...all, [b.id]: values }))}
            />
          </div>
        ))}
      </details>
      <details>
        <summary>Buildings</summary>
        <p className="muted">A building goes with everything inside it.</p>
        <Ticks
          options={game.ownBuildings
            .filter((b) => b.status === 'active')
            .map((b) => ({ id: b.id, label: placeName(b) }))}
          chosen={giveBuildings}
          onChange={setGiveBuildings}
        />
        {givesCapital && (
          <p className="warn">
            A capital takes its income with it, and selling one does not earn another.
          </p>
        )}
      </details>
      {trophies.length > 0 && (
        <details>
          <summary>Trophies</summary>
          <Ticks
            options={trophies.map((t) => ({
              id: t.instanceId,
              label: `${assetName(t.assetId)}: ${t.battleName}`,
            }))}
            chosen={giveTrophies}
            onChange={setGiveTrophies}
          />
        </details>
      )}

      <h3>You ask</h3>
      <details>
        <summary>Resources and goods</summary>
        <StoreSelect label="Send it to" stores={stores} value={goodsTo} onChange={setGoodsTo} />
        <AmountInputs ids={GOODS} values={askGoods} onChange={setAskGoods} />
      </details>
      <details>
        <summary>Units</summary>
        <AmountInputs ids={UNITS} values={askUnits} onChange={setAskUnits} />
      </details>
      {recipient && (
        <details>
          <summary>Their buildings</summary>
          <Ticks
            options={game.worldBuildings
              .filter((b) => b.ownerId === recipient.id && b.status === 'active')
              .map((b) => ({ id: b.id, label: placeName(b) }))}
            chosen={askBuildings}
            onChange={setAskBuildings}
          />
        </details>
      )}

      {needsHome &&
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
      <label>
        Open for (game hours)
        <input
          type="number"
          min={1}
          max={definitions.config.trade.maxHours}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        />
      </label>
      <p className="muted">
        What you give is set aside until the offer is answered. Goods then travel by convoy, which
        others can raid.
      </p>
      <button
        type="submit"
        className="primary"
        disabled={busy || nothing || !valid || (needsHome && !home)}
      >
        {to ? 'Send offer' : 'List for anyone'}
      </button>
      {error && <p className="form-error">{error}</p>}
    </form>
  );
}
