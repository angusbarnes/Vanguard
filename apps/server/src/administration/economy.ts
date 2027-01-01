import { sql } from 'drizzle-orm';
import type { WorldRow } from '@vanguard/db';
import { commoditiesOf } from '@vanguard/game-engine';
import type { EconomyResponse } from '@vanguard/shared';
import type { GameContext } from '../context';
import { getMarket } from '../market/service';

/**
 * How much money there is, and what it is worth (spec 22.6). Everything follows
 * from the ledger and its totals, so nothing has to be recorded for it: coins are
 * created when a SYSTEM account pays them out, and destroyed when one takes them in.
 */

const DAYS = 14;

export async function getEconomy(ctx: GameContext, world: WorldRow): Promise<EconomyResponse> {
  const { definitions, db } = ctx;
  const { currency } = definitions.config.money;
  const commodities = commoditiesOf(definitions);
  const basePrices = new Map(commodities.map((c) => [c.id, c.market.basePrice]));

  const players = await db.execute<{
    id: string;
    name: string;
    accounts: string;
    in_offers: string;
  }>(sql`
    select p.id, coalesce(s.display_name, p.username) as name,
      coalesce((select sum(v.quantity) from bank_accounts k
                join asset_balances v on v.account_id = k.account_id
                where k.world_id = ${world.id} and k.player_id = p.id
                  and v.asset_definition_id = ${currency}), 0) as accounts,
      coalesce((select sum(v.quantity) from trade_offers o
                join asset_balances v on v.account_id = o.escrow_account_id
                where o.world_id = ${world.id} and o.seller_player_id = p.id
                  and v.asset_definition_id = ${currency}), 0) as in_offers
    from asset_accounts a
    join players p on p.id = a.owner_player_id
    left join player_settings s on s.player_id = p.id
    where a.world_id = ${world.id} and a.account_type = 'PLAYER'
    order by accounts desc, name`);

  // By the database's clock, which also dates the transactions.
  const since = sql`date_trunc('day', now(), 'UTC') - ${DAYS - 1} * interval '1 day'`;
  const day = sql`to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD')`;
  const flows = await db.execute<{
    date: string;
    created: string;
    destroyed: string;
    tariff: string;
  }>(sql`
    select ${day} as date,
      coalesce(-sum(e.quantity_delta) filter (where e.quantity_delta < 0), 0) as created,
      coalesce(sum(e.quantity_delta) filter (where e.quantity_delta > 0), 0) as destroyed,
      coalesce(sum(e.quantity_delta) filter (where t.transaction_type = 'SERVER_TARIFF'), 0) as tariff
    from asset_transactions t
    join asset_journal_entries e on e.transaction_id = t.id
    join asset_accounts a on a.id = e.account_id
    where t.world_id = ${world.id} and t.created_at >= ${since}
      and a.account_type = 'SYSTEM' and e.asset_definition_id = ${currency}
    group by 1`);

  // What was traded on the market, and for how much, so what an average commodity cost.
  const paid = await db.execute<{ date: string; quantity: string }>(sql`
    select ${day} as date, sum(abs(e.quantity_delta)) as quantity
    from asset_transactions t
    join asset_journal_entries e on e.transaction_id = t.id
    join asset_accounts a on a.id = e.account_id
    where t.world_id = ${world.id} and t.created_at >= ${since}
      and t.transaction_type in ('MARKET_SALE', 'MARKET_PURCHASE')
      and a.account_type = 'SYSTEM' and a.system_key = 'mint'
    group by 1`);
  const goods = await db.execute<{ date: string; asset: string; quantity: string }>(sql`
    select to_char(day, 'YYYY-MM-DD') as date, asset_definition_id as asset,
      sum(gained + lost) as quantity
    from goods_flows
    where world_id = ${world.id} and day >= (${since})::date and owner_id <> ${world.id}
      and transaction_type in ('MARKET_SALE', 'MARKET_PURCHASE')
    group by 1, 2`);

  const byDate = new Map(flows.map((f) => [f.date, f]));
  const paidOn = new Map(paid.map((p) => [p.date, Number(p.quantity)]));
  const orders = Map.groupBy(goods, (t) => t.date);
  const indexOn = (date: string): number | null => {
    const worth = (orders.get(date) ?? []).reduce(
      (sum, { asset, quantity }) => sum + Number(quantity) * (basePrices.get(asset) ?? 0),
      0,
    );
    return worth > 0 ? (100 * (paidOn.get(date) ?? 0)) / worth : null;
  };
  const dates = [...new Set([...byDate.keys(), ...orders.keys()])].sort().reverse();

  const { listings } = await getMarket(ctx, world);
  const ratios = listings.map((l) => l.sellPrice / (basePrices.get(l.assetId) ?? l.sellPrice));
  const report = players.map((p) => ({
    id: p.id,
    name: p.name,
    accounts: Number(p.accounts),
    inOffers: Number(p.in_offers),
  }));
  return {
    supply: report.reduce((sum, p) => sum + p.accounts + p.inOffers, 0),
    players: report,
    priceIndex:
      ratios.length === 0 ? 100 : (100 * ratios.reduce((a, b) => a + b, 0)) / ratios.length,
    days: dates.map((date) => ({
      date,
      created: Number(byDate.get(date)?.created ?? 0),
      destroyed: Number(byDate.get(date)?.destroyed ?? 0),
      tariff: Number(byDate.get(date)?.tariff ?? 0),
      priceIndex: indexOn(date),
    })),
  };
}
