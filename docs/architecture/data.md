# Data: who is responsible for what

## Division of work

| The server (in memory)                                                | The database                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Knows the present state of the world and answers from it              | Keeps the last saved state, for the next start                                                    |
| Decides everything: what is allowed, what it costs, what happens next | Decides nothing. It has no triggers and no stored procedures                                      |
| Puts things in order: the queue                                       | Makes a turn all or nothing: one transaction                                                      |
| Checks rules, with reasons that players understand                    | Checks the impossible as a last resort: no negative balances, unique names, one building per tile |
| Forgets history at once                                               | Keeps history, and adds it up for reports                                                         |

## Who has what

| Where                                | What                                                                                                                                                                                                                         | How to use it                                                      |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Memory, mirrored in the database** | Worlds, clocks, absences, buildings, jobs, research, armies, battles and who is in them, convoys, schedules, accounts, balances, trophies and other unique assets, bank accounts, payment choices, open offers, trade orders | Read with `memoryOf` or loaders; change with `addRow`, `changeRow` |
| **Memory only, derived**             | Land, ways over land, the next military moment, what each client knows, timers that failed                                                                                                                                   | Ask `loadLand`, `ctx.routes`; never save it                        |
| **Database only**                    | Journal, movements and totals of goods, market prices and their history, world settings, the map, what is in an offer, rounds of battles, sessions, preferences                                                              | SQL within the turn                                                |
| **Definitions in code**              | Buildings, units, rules                                                                                                                                                                                                      | `ctx.definitions`, the registry                                    |

Players and deposits are in memory too, to be read. They don't change during a game.

## Where the two meet

These are the places where state passes from one to the other. Mistakes are made here.

1. **Loading.** The first turn after a start, or after an unclear failure, reads all mirrored tables in one snapshot.
2. **The end of a turn.** `memory.save(tx)` writes changed rows within the transaction of the turn. Then the commit, then the events. If the process dies
   before the commit, nobody has heard of it.
3. **The middle of a turn.** `saveChanges(tx)` writes early, when SQL needs to see or refer to new rows.
4. **SQL that changes a mirrored table directly.** Rare, and it has to hand over the result with `remember(tx, table, query.returning())`, or the memory is wrong.
5. **Routine work** is ahead of the database by up to 5 s ([why that is safe](world-process.md#routine-work-is-saved-later)). So **never look into the
   database to see the present**, and stop the server before you edit it by hand.
6. **`pnpm world:verify`** saves, compares both and reports differences. In tests this happens after every turn.

## Assets and the ledger

Everything that can be owned is an asset, in an account.

- **Fungible** assets (resources, items, units, coins) are balances: account, asset, quantity.
- **Unique** ones (trophies, buildings) are instances with one owner.
- **Accounts** belong to a player (the main inventory), a building, an army, a convoy, an open offer (escrow), a bank, or the market. `SYSTEM` accounts
  (`production`, `consumption`, `construction`, `manufacturing`, `research`, `mint`, `merchants`, `battle`, `grants`, `admin`, `treasury`) stand for the rest of the
  world: goods come from there and go there, and they have no balance.

**`postTransaction`** is the only way to move anything. It takes a type, a description and entries that **add up to zero** for each asset, checks that
nobody goes below zero, and changes the balances. So nothing appears or disappears by accident: "destroyed" means moved to a system account.

What is kept of it:

| Assets                     | Kept                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Coins, trophies, buildings | Every transaction with its entries, for ever. Balances can be worked out again from the journal                       |
| Goods and units            | Daily totals per owner, type and asset (`goods_flows`) for ever, and single movements (`goods_movements`) for 30 days |
| Routine                    | Of hourly collection, feeding and the like only the daily totals                                                      |

`pnpm ledger:verify` checks that both agree with the balances.

**Adding a kind of movement:** add a type in `assets/ledger.ts`, say whether it is routine, and choose the system account. Use the helpers that know who
pays and who receives ([economy.md](../economy.md#payment-and-reception)), instead of picking an account yourself.

## Tables and migrations

Tables are in [packages/db/src/schema](../../packages/db/src/schema), one file per subject, with a comment on every column that needs one.

1. Change the schema. Then `pnpm db:generate --name <change>` writes the SQL. Read it.
2. `pnpm db:migrate` applies it. **Never edit a migration that has been applied.**
3. Add statements by hand where existing rows need values, and try the migration on a copy of a real world first.
4. A new table that rules look at in every turn belongs in memory: add it to `WorldMemory` (table, indexes, loading, and its place in the order of saving,
   after those it refers to). History and large, rarely read data stay in the database.

## Keep in mind

- Definitions are not in the database, except for the list of asset ids, which balances refer to.
- Ids are UUIDs, made by the server.
- Money and goods are whole numbers everywhere.
- Passwords are plain text while `PASSWORD_SCHEME=plain`. Sessions are kept as a hash of their token.
