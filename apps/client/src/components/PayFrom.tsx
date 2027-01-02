import { AUTOMATIC } from '@vanguard/shared';
import { COINS } from '../game/bank';
import { totalOf } from '../game/contents';
import { formatCompact } from '../game/format';
import { payers, payingStore, sourceOf } from '../game/stores';
import { useAct, usePlay } from '../state/play';
import { AccountSelect } from './AccountSelect';

/** Chooses what an order is paid from: a store for the goods, and an account for the coins. */
export function PayFrom({ cost }: { cost: Readonly<Record<string, number>> }) {
  return (
    <div className="fields">
      {Object.keys(cost).some((id) => id !== COINS) && <GoodsFrom />}
      <AccountSelect label="Coins from" cost={cost} compact />
    </div>
  );
}

/** The server remembers this choice as well. Says nothing to a player with one store. */
function GoodsFrom() {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const stores = payers(game.stores);
  if (stores.length < 2) return null;
  const chosen = payingStore(stores, game.goodsFrom);
  return (
    <label className="field">
      Goods from
      <select
        value={chosen ? sourceOf(chosen) : AUTOMATIC}
        disabled={busy}
        onChange={(e) => act(() => game.chooseGoodsSource(e.target.value))}
      >
        <option value={AUTOMATIC}>
          Automatic: {formatCompact(stores.reduce((sum, s) => sum + totalOf(s.goods), 0))} goods
        </option>
        {stores.map((s) => (
          <option key={s.id} value={sourceOf(s)}>
            {s.name}: {formatCompact(totalOf(s.goods))} goods
          </option>
        ))}
      </select>
    </label>
  );
}
