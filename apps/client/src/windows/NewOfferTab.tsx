import { useEffect, useState, type ReactNode } from 'react';
import type {
  CreateTradeRequest,
  OwnedBuilding,
  PlayerSummary,
  PublicBuilding,
} from '@vanguard/shared';
import { fetchPlayers } from '../api/trades';
import { fetchBuildingsOf } from '../api/world';
import { AccountSelect } from '../components/AccountSelect';
import { AssetIcon, GOODS_IDS, UNIT_IDS } from '../components/Assets';
import { StoreSelect } from '../components/StoreSelect';
import { formatTile } from '../game/armies';
import { COINS, splitCoins } from '../game/bank';
import { assetName, buildingName, definitions } from '../game/definitions';
import { storesOf } from '../game/stores';
import { garrisons, hasTradingPost, sourcesFor, unitHolders, unitsIn } from '../game/trades';
import type { Trophy } from '../game/trophies';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Chips, Failure, Hint } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Quantity } from '../ui/Quantity';
import { Slot } from '../ui/Slot';
import { PlaceSelect } from './OffersTab';

const { trade: TERMS } = definitions.config;
/** More than anyone will ever have, for the field of what is asked for. */
const MOST_TO_ASK = 999_999;
const MOST_COINS_TO_ASK = 99_999_999;
/** Coins are paid from account to account, and everything else goes by convoy. */
const TRADED_IDS = [COINS, ...GOODS_IDS];
const HOURS = [6, 12, 24, 48, 72, 168].filter((h) => h <= TERMS.maxHours);

type Kind = 'goods' | 'units' | 'buildings' | 'trophies';

/** What is on one side of the table. */
interface Pile {
  goods: Readonly<Record<string, number>>;
  units: Readonly<Record<string, number>>;
  buildings: readonly string[];
  trophies: readonly string[];
}
const NOTHING: Pile = { goods: {}, units: {}, buildings: [], trophies: [] };
const isEmpty = (p: Pile) =>
  Object.keys(p.goods).length +
    Object.keys(p.units).length +
    p.buildings.length +
    p.trophies.length ===
  0;

/** What can be put on one side. */
interface Choice {
  goods: Readonly<Record<string, number>>;
  units: Readonly<Record<string, number>>;
  buildings: readonly Pick<OwnedBuilding, 'id' | 'buildingType' | 'name' | 'x' | 'y'>[];
  trophies: readonly Trophy[];
}

/** A barter table: what the player gives on one side, what they ask on the other. */
export function NewOfferTab() {
  const { game } = usePlay();
  const { open } = useUi();
  const [players, setPlayers] = useState<readonly PlayerSummary[]>([]);
  const [to, setTo] = useState('');
  const [hours, setHours] = useState(TERMS.defaultHours);
  const [give, setGive] = useState<Pile>(NOTHING);
  const [ask, setAsk] = useState<Pile>(NOTHING);
  const [receiveAt, setReceiveAt] = useState('');
  const [firstFrom, setFirstFrom] = useState('');
  const [goodsFrom, setGoodsFrom] = useState('');
  const [goodsTo, setGoodsTo] = useState('');
  const [theirBuildings, setTheirBuildings] = useState<readonly PublicBuilding[]>([]);
  const { busy, error, run } = useCommand();
  useEffect(() => {
    let cancelled = false;
    fetchPlayers()
      .then((r) => !cancelled && setPlayers(r.players))
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!to) return;
    let cancelled = false;
    fetchBuildingsOf(to)
      .then((r) => !cancelled && setTheirBuildings(r.buildings))
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [to]);

  const recipient = players.find((p) => p.id === to);
  const stores = storesOf(game.balances, game.ownBuildings);
  const from = stores.find((s) => s.id === goodsFrom) ?? stores[0]!;
  // Units go along with a building that is given away, so they cannot be given twice.
  const holders = unitHolders(game.ownBuildings).filter((b) => !give.buildings.includes(b.id));
  const homes = garrisons(game.ownBuildings).filter((b) => !give.buildings.includes(b.id));
  const home = homes.find((b) => b.id === receiveAt) ?? homes[0];
  const available: Record<string, number> = {};
  for (const b of holders) {
    for (const [id, n] of Object.entries(unitsIn(b))) available[id] = (available[id] ?? 0) + n;
  }
  const mine: Choice = {
    goods: { ...from.goods, [COINS]: game.coins },
    units: available,
    buildings: game.ownBuildings.filter((b) => b.status === 'active'),
    trophies: game.trophies.filter((t) => (t.buildingId ?? '') === from.id),
  };
  const anything = (ids: readonly string[]) =>
    Object.fromEntries(ids.map((id) => [id, MOST_TO_ASK]));
  const theirs: Choice = {
    goods: { ...anything(GOODS_IDS), [COINS]: MOST_COINS_TO_ASK },
    units: anything(UNIT_IDS),
    buildings: theirBuildings.filter((b) => b.ownerId === to && b.status === 'active'),
    trophies: [],
  };
  const asksUnits = Object.keys(ask.units).length > 0;
  const givesCapital = game.ownBuildings.some(
    (b) => give.buildings.includes(b.id) && definitions.buildings.get(b.buildingType)?.incomePerDay,
  );
  const problem = !hasTradingPost(game.ownBuildings)
    ? 'You need a finished, undamaged trading post to make an offer.'
    : asksUnits && !home
      ? 'You need a garrison for their units to march to.'
      : null;

  const send = () => {
    const request: CreateTradeRequest = {
      ...(to && { toPlayerId: to }),
      ...(from.id && { goodsFrom: from.id }),
      ...(goodsTo && { goodsTo }),
      hours,
      offer: {
        goods: give.goods,
        units: sourcesFor(give.units, holders, firstFrom),
        buildingIds: [...give.buildings],
        trophyIds: [...give.trophies],
      },
      request: { goods: ask.goods, units: ask.units, buildingIds: [...ask.buildings] },
      ...(asksUnits && home && { receiveAt: home.id }),
    };
    void run(async () => {
      await game.sendOffer(request);
      game.notify(recipient ? `Your offer went to ${recipient.name}.` : 'Your offer is listed.');
      open('trade', 'offers');
    });
  };

  return (
    <div className="barter">
      <div className="fields">
        <label className="field">
          To
          <select
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setAsk((a) => ({ ...a, buildings: [] }));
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
        <label className="field">
          Open for
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[...new Set([...HOURS, TERMS.defaultHours])]
              .sort((a, b) => a - b)
              .map((h) => (
                <option key={h} value={h}>
                  {h} hours
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="table-sides">
        <Side title="You give" pile={give} choice={mine} onChange={setGive}>
          <StoreSelect
            label="Goods out of"
            stores={stores}
            value={from.id}
            onChange={(id) => {
              setGoodsFrom(id);
              setGive((g) => {
                const { coins } = splitCoins(g.goods);
                return { ...g, goods: coins > 0 ? { [COINS]: coins } : {}, trophies: [] };
              });
            }}
          />
          {give.goods[COINS] ? (
            <AccountSelect label="Coins out of" />
          ) : (
            ask.goods[COINS] && <AccountSelect income />
          )}
          {Object.keys(give.units).length > 0 && (
            <PlaceSelect
              label="Units first from"
              places={holders}
              value={firstFrom}
              onChange={setFirstFrom}
            />
          )}
          {givesCapital && (
            <p className="warn">
              A capital takes its income with it, and selling one does not earn another.
            </p>
          )}
        </Side>
        <Side title="You ask" pile={ask} choice={theirs} onChange={setAsk} open>
          <StoreSelect
            label="Goods sent to"
            stores={stores}
            value={goodsTo}
            onChange={setGoodsTo}
          />
          {asksUnits && (
            <PlaceSelect
              label="Units march to"
              places={homes}
              value={home?.id ?? ''}
              onChange={setReceiveAt}
            />
          )}
        </Side>
      </div>
      <footer className="window-footer">
        <div className="dialog-summary">
          <Failure message={error} />
          {problem ? (
            <span className="warn">{problem}</span>
          ) : (
            <span className="muted with-icon">
              What you give is set aside until the offer is answered.
              <Hint>
                Goods then travel by convoy, which others can raid. Coins are in the other account
                at once. Units march. A building goes with everything inside it, but a bank has to
                be empty.
              </Hint>
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn primary"
          disabled={busy || isEmpty(give) || problem !== null}
          onClick={send}
        >
          {recipient ? `Offer to ${recipient.name}` : 'List for anyone'}
        </button>
      </footer>
    </div>
  );
}

const KINDS: { id: Kind; label: string }[] = [
  { id: 'goods', label: 'Goods' },
  { id: 'units', label: 'Units' },
  { id: 'buildings', label: 'Buildings' },
  { id: 'trophies', label: 'Trophies' },
];

function Side({
  title,
  pile,
  choice,
  open = false,
  onChange,
  children,
}: {
  title: string;
  pile: Pile;
  choice: Choice;
  /** There is no limit to what can be asked for. */
  open?: boolean;
  onChange: (pile: Pile) => void;
  children?: ReactNode;
}) {
  const [kind, setKind] = useState<Kind>('goods');
  const [active, setActive] = useState<{ kind: 'goods' | 'units'; id: string } | null>(null);
  const amountOf = (k: 'goods' | 'units', id: string) => pile[k][id] ?? 0;
  const setAmount = (k: 'goods' | 'units', id: string, n: number) => {
    const next = { ...pile[k], [id]: n };
    if (n === 0) delete next[id];
    onChange({ ...pile, [k]: next });
  };
  const toggle = (k: 'buildings' | 'trophies', id: string) =>
    onChange({
      ...pile,
      [k]: pile[k].includes(id) ? pile[k].filter((x) => x !== id) : [...pile[k], id],
    });
  const pick = (k: 'goods' | 'units', id: string) => {
    if (amountOf(k, id) === 0) setAmount(k, id, 1);
    setActive({ kind: k, id });
  };
  const kinds = KINDS.filter(
    (k) => k.id === 'goods' || k.id === 'units' || choice[k.id].length > 0,
  );
  const shown = kinds.some((k) => k.id === kind) ? kind : 'goods';
  const building = (b: Choice['buildings'][number], onClick: () => void) => (
    <Slot
      key={b.id}
      id={b.buildingType}
      name={b.name ?? buildingName(b.buildingType)}
      hint={`At ${formatTile(b)}`}
      selected={pile.buildings.includes(b.id)}
      onClick={onClick}
    />
  );
  const trophy = (t: Trophy) => (
    <Slot
      key={t.instanceId}
      id={t.assetId}
      name={t.battleName}
      hint={t.summary}
      selected={pile.trophies.includes(t.instanceId)}
      onClick={() => toggle('trophies', t.instanceId)}
    />
  );
  const amounts = (['goods', 'units'] as const).flatMap((k) =>
    Object.entries(pile[k]).map(([id, n]) => (
      <Slot
        key={id}
        id={id}
        name={assetName(id)}
        count={n}
        selected={active?.id === id}
        onClick={() => setActive({ kind: k, id })}
      />
    )),
  );
  const present = (k: 'goods' | 'units') =>
    (k === 'goods' ? TRADED_IDS : UNIT_IDS).filter((id) => (choice[k][id] ?? 0) > 0);
  return (
    <section className="table-side" aria-label={title}>
      <h3>{title}</h3>
      <div className="pile">
        {amounts}
        {choice.buildings
          .filter((b) => pile.buildings.includes(b.id))
          .map((b) => building(b, () => toggle('buildings', b.id)))}
        {choice.trophies.filter((t) => pile.trophies.includes(t.instanceId)).map(trophy)}
        {isEmpty(pile) && <p className="muted">Nothing yet. Choose from below.</p>}
      </div>
      {active && amountOf(active.kind, active.id) > 0 && (
        <div className="amount-editor">
          <AssetIcon id={active.id} size={32} />
          <Quantity
            key={active.id}
            label={assetName(active.id)}
            value={amountOf(active.kind, active.id)}
            max={choice[active.kind][active.id] ?? 0}
            shares={!open}
            slider={!open}
            onChange={(n) => setAmount(active.kind, active.id, n)}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={`Take away ${assetName(active.id)}`}
            onClick={() => {
              setAmount(active.kind, active.id, 0);
              setActive(null);
            }}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      <Chips label={`${title}: kind`} value={shown} options={kinds} onChange={setKind} />
      <div className="slot-grid picker">
        {(shown === 'goods' || shown === 'units') &&
          present(shown).map((id) => (
            <Slot
              key={id}
              id={id}
              name={assetName(id)}
              {...(!open && { count: (choice[shown][id] ?? 0) - amountOf(shown, id) })}
              selected={amountOf(shown, id) > 0}
              onClick={() => pick(shown, id)}
            />
          ))}
        {(shown === 'goods' || shown === 'units') && present(shown).length === 0 && (
          <p className="muted">
            {shown === 'units' ? 'No units in any building.' : 'There is nothing here.'}
          </p>
        )}
        {shown === 'buildings' &&
          choice.buildings.map((b) => building(b, () => toggle('buildings', b.id)))}
        {shown === 'trophies' && choice.trophies.map(trophy)}
      </div>
      <div className="fields">{children}</div>
    </section>
  );
}
