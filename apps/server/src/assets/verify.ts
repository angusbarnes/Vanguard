import { sql } from 'drizzle-orm';
import type { DbExecutor } from '@vanguard/db';

/**
 * Audits the ledger (spec 24.3): stored money and ownership must be exactly what
 * the journal says, and all goods together what was ever gained less what was lost.
 * Returns a description of every problem.
 */
export async function verifyLedger(db: DbExecutor): Promise<string[]> {
  const checks = [
    sql`
      select 'transaction ' || transaction_id || ' does not balance for ' || asset_definition_id
             || ' (off by ' || sum(quantity_delta) || ')' as problem
      from asset_journal_entries
      group by transaction_id, asset_definition_id, unique_asset_instance_id
      having sum(quantity_delta) <> 0`,
    sql`
      select 'transaction ' || t.id || ' has no journal entries' as problem
      from asset_transactions t
      where not exists (select 1 from asset_journal_entries e where e.transaction_id = t.id)
        and not exists (select 1 from goods_movements m where m.transaction_id = t.id)`,
    sql`
      with journal as (
        select e.account_id, e.asset_definition_id, sum(e.quantity_delta) as total
        from asset_journal_entries e
        join asset_accounts a on a.id = e.account_id
        where a.account_type <> 'SYSTEM' and e.unique_asset_instance_id is null
        group by e.account_id, e.asset_definition_id
      ), money as (
        select b.* from asset_balances b
        join asset_definitions d on d.id = b.asset_definition_id
        where d.category = 'currency'
      )
      select 'account ' || coalesce(j.account_id, b.account_id) || ' holds '
             || coalesce(b.quantity, 0) || ' ' || coalesce(j.asset_definition_id, b.asset_definition_id)
             || ' but its journal says ' || coalesce(j.total, 0) as problem
      from journal j
      full join money b
        on b.account_id = j.account_id and b.asset_definition_id = j.asset_definition_id
      where coalesce(j.total, 0) <> coalesce(b.quantity, 0)`,
    sql`
      with held as (
        select a.world_id, b.asset_definition_id, sum(b.quantity) as total
        from asset_balances b
        join asset_accounts a on a.id = b.account_id
        join asset_definitions d on d.id = b.asset_definition_id
        where d.category <> 'currency'
        group by 1, 2
      ), moved as (
        select world_id, asset_definition_id, sum(gained - lost) as total
        from goods_flows
        group by 1, 2
      )
      select 'all stores together hold ' || coalesce(h.total, 0) || ' ' || asset_definition_id
             || ' but ' || coalesce(m.total, 0) || ' should be there' as problem
      from held h
      full join moved m using (world_id, asset_definition_id)
      where coalesce(h.total, 0) <> coalesce(m.total, 0)`,
    sql`
      select 'asset instance ' || i.id || ' is not held by the account that last received it' as problem
      from asset_instances i
      left join lateral (
        select e.account_id
        from asset_journal_entries e
        where e.unique_asset_instance_id = i.id and e.quantity_delta = 1
        order by e.id desc
        limit 1
      ) last on true
      where last.account_id is distinct from i.account_id`,
    sql`
      select 'building ' || b.id || ' disagrees with its asset instance about its owner' as problem
      from buildings b
      join asset_instances i on i.id = b.asset_instance_id
      join asset_accounts a on a.id = i.account_id
      left join trade_offers o on o.escrow_account_id = a.id and o.status = 'open'
      where b.status <> 'destroyed'
        and coalesce(a.owner_player_id, o.seller_player_id) is distinct from b.owner_player_id`,
    sql`
      select 'trade offer ' || o.id || ' is ' || o.status || ' but still holds something' as problem
      from trade_offers o
      where o.status <> 'open'
        and (exists (select 1 from asset_balances v
                     where v.account_id = o.escrow_account_id and v.quantity > 0)
             or exists (select 1 from asset_instances i where i.account_id = o.escrow_account_id))`,
    sql`
      select 'destroyed building ' || b.id || ' still holds something or is still owned' as problem
      from buildings b
      join asset_instances i on i.id = b.asset_instance_id
      join asset_accounts a on a.id = i.account_id
      where b.status = 'destroyed'
        and (i.status <> 'destroyed' or a.account_type <> 'SYSTEM'
             or exists (select 1 from asset_balances v
                        where v.account_id = b.inventory_account_id and v.quantity > 0)
             or exists (select 1 from asset_instances k
                        where k.account_id = b.inventory_account_id)
             or exists (select 1 from production_jobs j
                        where j.building_id = b.id and j.status = 'in_progress'))`,
    sql`
      select 'account ' || v.account_id || ' (' || a.account_type || ') holds ' || v.quantity || ' '
             || v.asset_definition_id || ', which does not belong there' as problem
      from asset_balances v
      join asset_accounts a on a.id = v.account_id
      join asset_definitions d on d.id = v.asset_definition_id
      where v.quantity > 0
        and case when d.category = 'currency' then a.account_type not in ('BANK', 'ESCROW')
                 else a.account_type = 'BANK' end`,
    sql`
      select 'bank account ' || k.account_id || ' is closed but not empty, or its bank is gone' as problem
      from bank_accounts k
      left join buildings b on b.id = k.bank_building_id
      where (k.closed_at is null and b.status = 'destroyed')
         or (k.closed_at is not null
             and exists (select 1 from asset_balances v
                         where v.account_id = k.account_id and v.quantity > 0))`,
    sql`
      select 'convoy ' || c.id || ' is ' || c.status || ' but '
             || (case when c.status = 'travelling' then 'empty' else 'still holds something' end)
             as problem
      from convoys c
      where (c.status = 'travelling')
        <> (exists (select 1 from asset_balances v
                    where v.account_id = c.inventory_account_id and v.quantity > 0)
            or exists (select 1 from asset_instances i where i.account_id = c.inventory_account_id))`,
    sql`
      select 'army ' || r.id || ' is ' || r.status || ' but holds '
             || coalesce(sum(b.quantity) filter (where d.category = 'unit'), 0) || ' units' as problem
      from armies r
      left join asset_balances b on b.account_id = r.inventory_account_id
      left join asset_definitions d on d.id = b.asset_definition_id
      group by r.id, r.status
      having (r.status = 'active') <> (coalesce(sum(b.quantity) filter (where d.category = 'unit'), 0) > 0)
          or (r.status <> 'active' and coalesce(sum(b.quantity), 0) > 0)`,
    sql`
      select 'army ' || r.id || ' and its battles disagree about whether it is fighting' as problem
      from armies r
      left join battle_participants p
        on p.army_id = r.id and p.status in ('fighting', 'retreating')
      left join battles b on b.id = p.battle_id and b.status = 'active'
      where r.battle_id is distinct from b.id or (p.army_id is not null and b.id is null)`,
  ];
  const problems: string[] = [];
  for (const check of checks) {
    const rows = await db.execute<{ problem: string }>(check);
    problems.push(...rows.map((r) => r.problem));
  }
  return problems;
}
