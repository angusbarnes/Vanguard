# Architecture review (2027-01-01)

Taken when the MVP was declared reached. Figures come from the development database (3 players, 819 buildings, 128 x 128 map, game speed 60, 112 game days of play) on one Windows machine with PostgreSQL in Docker. Nothing was load tested, and the client's frame rate was not measured.

## Verdict

The foundations are sound: the rules live in a pure engine with time and randomness passed in, content is data, and assets change in one place (`apps/server/src/assets/ledger.ts`). The weak point is the layer between the engine and the database. It reloads the whole world for nearly every change, under one lock, and records every routine movement for ever.

## 1. Database clutter and the ledger

The database is 270 MB.

| Table                   | Rows      | Size   | What fills it                                                            |
| ----------------------- | --------- | ------ | ------------------------------------------------------------------------ |
| `asset_journal_entries` | 1,330,000 | 194 MB | Collection 75%, manufacturing jobs 16%, food and income most of the rest |
| `scheduled_events`      | 47,000    | 28 MB  | 89% are "batch finished"                                                 |
| `asset_transactions`    | 99,000    | 26 MB  | 85% are job started and job finished                                     |
| `production_jobs`       | 42,000    | 8 MB   | Finished jobs, never deleted                                             |

Growth follows game time. At speed 1 this world would add roughly 900 MB a year, and more players mean more buildings.

**Is the central ledger needed?** The single write path is needed. A permanent journal of every movement is not.

- What prevents duplication and overspending is the database transaction together with the conditional debit (`quantity >= amount` in the same statement). Neither depends on the journal. `asset_balances` is already the source of truth.
- What the database does not catch by itself is a bug in our code that credits without debiting. The balance check in `postTransaction` (`validateJournal`) catches that, and works whether or not the entries are stored.
- The journal gives the history screen and `pnpm ledger:verify`.
- The ledger is not the same thing as idempotency. Request idempotency was never built (backlog T4).

**The fixes below were superseded by the transition plan (section 6).** The findings stand.

**Recommended:** keep `postTransaction` and its checks, and change what it stores.

1. Delete processed events and finished jobs after a few days (T1). Small, no design question.
2. Net each collection: one debit per source and one credit per destination for each good, instead of up to four entries for every building. This should cut collection entries by well over ten times.
3. Stop running continuous buildings as one job per batch (T21). Accrue them as mines do. This removes most events, jobs and job transactions.
4. Then give routine types (collection, production, consumption, income, supply) a short life, such as 3 real days, and keep what players care about (trade, market, losses, tolls, trophies, founding, grants, admin).

**Writing logs to files** is possible, but a file is not part of the database transaction: it must be written after the commit and can lose the last lines in a crash. With steps 2 to 4 the volume is small enough to stay in PostgreSQL, so files are not worth their code yet.

**Before purging anything**, three things depend on old rows:

- `buildings/construction.ts` counts `FOUNDING` transactions to decide who gets a free building. Deleting them would hand out free capitals again. Store that as state.
- `assets/verify.ts` compares balances with the sum of the whole journal. It needs a checkpoint (opening entries) or must drop that check.
- The database refuses updates and deletes on the journal tables, so purging needs a migration.

## 2. Scalability

### Locking and simulation

This is the first real limit, well before rendering or networking.

- Every command and every scheduled event takes one lock on the world and then loads all buildings, their contents and jobs, all armies, battles, convoys and research (`withMilitary` in `battles/military.ts`).
- A command that changes nothing took **0.47 s** here (six runs, rolled back). One world can therefore do about two things a second, whether that is a player's click or a batch of ammunition.
- At speed 60 the scheduled events alone kept the lock busy an estimated 15% of the time.

**The route is now section 6,** which goes straight to step 4 below.

**Do not build zone locking now.** Splitting locks would add deadlock and boundary cases (armies, convoys and auras cross zones) and would leave each command still loading too much. In order:

1. Profile one command. The load is many queries of the form `in (hundreds of ids)`, but I have not measured which part dominates.
2. Commands about the economy (collect, build, research, market, trade) skip the reload when no military moment is due, and lock only the player and the buildings (T22).
3. Load only what is near the armies and battles for the military part. Process events due at the same moment under one load.
4. Only if that is not enough, move to **one world process that keeps the state in memory** and writes changes to PostgreSQL. It takes commands one at a time, so it needs no row locks, and the engine already works on an in-memory state object. Zones would later be partitions of this process.

### Networking

- A player's building list is **200 to 270 KB**, and the client fetches it again after many events, including a change to any one building (`state/useGame.ts`). Apply the event payload, or fetch the one building, and group bursts (T23). This is the cheapest large win.
- Everyone hears about everything. For 16 players that is acceptable. Filtering by area is only worth it with fog of war or a much larger map.
- Live events go through PostgreSQL `NOTIFY`, which is fine here. Player presence assumes a single API process.

### Rendering and zoom

- Terrain is one Phaser tile layer, which copes well.
- Resource icons are 2,800 separate images in one container, and every building change destroys and redraws all building sprites and plates. Both grow with the map (T10).
- **Yes to stand-ins when zoomed out** (T24): below a zoom level, hide resource icons and building sprites and draw each capital's settlement as one circle in the owner's colour. Name plates already follow this pattern. It helps drawing and readability, but not network or memory unless the server also sends summaries.

## 3. Tests

492 tests in 62 files, 220 seconds, almost all of it in the integration tests. 9,200 lines of tests to 35,600 of source.

What is useful for changing the code safely:

| Keep                                                                            | Why                                                   |
| ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Engine unit tests                                                               | Fast, and where the rules are. The most useful by far |
| Money and ownership paths (ledger, trade, market, convoys, concurrent spending) | Failures here corrupt saves                           |
| One flow per system through the API                                             | Catches wiring mistakes that types miss               |

Not useful: tests that list the content (every building with a property), or that depend on current prices. Definitions are already checked against their schema and references when they load.

**Rule from now on** (in CLAUDE.md): adding or re-pricing a definition must not break a test. Two tests that did have been fixed, one of which was failing on `main` after the fulfillment centre's price changed. Integration tests still use the real definitions, so this can recur until they have their own fixtures (T26). Do not delete the existing integration tests in bulk; thin them when a change makes one a burden.

## 4. The map in the database

- Storing it there works now (16,400 tiles, under 3 MB). Terrain never changes and is already cached in server memory, so it gains nothing from being rows.
- **Ten times the area** (about 400 x 400): storage is still fine, but the client asks for the whole map in one request capped at 128 x 128 and refuses anything else. **Ten times each side** (1.6 million tiles) would also make import, the server's cache and the client's resource icons a problem.
- **With zones:** store terrain as chunks (for example 32 x 32 tiles, one row each, or read the map file), send chunks as the camera needs them, and keep deposits as rows because buildings point at them (T25). A zone is then a set of chunks.
- **With unit simulations in memory:** memory is authoritative and changed entities are written back to the database (section 6.1). It also means the API and worker can no longer both change the world: it becomes the single world process of section 2.

## 5. Other observations

- **The world's core sits in `battles/`.** `runInWorld`, used by collection and construction, is part of an 890-line military file. Move the command runner to `world/` when doing T22.
- **Large files:** `military/simulation.ts` (1,300 lines), `trade/service.ts`, `state/useGame.ts`. Split them when a goal takes you into them.
- **Before anyone else plays:** passwords are plain text, the seeded admin password is public in `.env.example`, the dev client is served to the local network (`vite --host`), and there is no backup, deployment or CI (T3, T6). Backups matter as soon as a save is worth keeping.
- **Documents:** the specification is 4,600 lines and there are twelve plan and note files. Plans for finished work could move to `docs/archive/`.
- **Local clutter:** `.worktrees/` holds about 430 MB in two old worktrees whose branches are merged.

## 6. Transition plan

Decided with the owner on 2027-01-01: the world moves into a persistent real-time simulation, one stage at a time, with the new features built where they will finally live. This section replaces the fixes suggested in sections 1 and 2 where they differ. Existing worlds need not survive any stage. Sizes are relative: S, M, L, XL.

### 6.1 Target design

**Test for where something belongs:** if it has a position or changes as time passes, the simulation owns it. If it is an agreement between players or a record of the past, the database owns it.

| Owner                          | State                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Simulation (one world process) | Buildings and their contents, main inventories, armies, convoys, battles, production, construction, research progress, later characters |
| Database                       | Players, settings, player state, bank accounts and coins, market stock and prices, trade offers, finished research, history             |
| Files                          | Terrain in chunks, definitions                                                                                                          |

The database still **stores** the simulation's state. It just stops being where the work happens.

**Persistence.** The world is loaded once and kept in memory. Changed entities are written back to ordinary tables:

- A player's command is committed before the player gets an answer.
- What time alone changes (production, movement) is written every few seconds. It can be recalculated after a crash from the last written times.
- A command that touches both sides (a market sale, a bank raid, a trade) writes the changed entities and the database rows **in one transaction**, and memory is updated only if it commits. There is one database and one writer, so no message queue or two-step protocol is needed.

This is simpler than the snapshots and command log suggested earlier, needs no replay, and keeps the world inspectable with queries.

**Commands and time.** Commands wait in one queue and run one at a time, so there are no row locks in the world. Timers are read from the entities themselves (`completesAt` and the like), so the world needs no rows in `scheduled_events`. The engine keeps jumping from one occurrence to the next. Fixed ticks arrive only when pathfinding and characters need them.

**Two clocks.** The speed setting stays, with 1x as the default and the normal way to play.

| Follows real time                                                                                                 | Follows simulation speed                                                |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Player characters, bank tariffs, server tariff, trade offer expiry, market price updates, time away from the game | Production, construction, research, armies, convoys, battles, NPC units |

Trade expiry and the offline collection limit use game time today and move to real time in stage 0.

### 6.2 Order of stages

| Stage | Content                                 | Size | Needs |
| ----- | --------------------------------------- | ---- | ----- |
| 0     | Groundwork                              | S    |       |
| 1     | Map chunks and level of detail          | M    |       |
| 2     | Money and banks                         | L    | 0     |
| 3     | Market                                  | M    | 2     |
| 4     | World process, then sending by area     | L    | 0, 1  |
| 5     | Economy inside the simulation           | XL   | 4     |
| 6     | Storage and logistics                   | L    | 5     |
| 7     | Military on ticks, paths and fog of war | XL   | 4, 5  |
| 8     | Characters, then detailed units         | XL   | 7     |

Stages 1 to 3 do not depend on the simulation: the map is read-only and money stays in the database. They give visible features before the risky part. The aim is **to build as little as possible twice**, which is why sending by area waits for the world process, and storage caps and new logistics wait for stage 5. Stage 2 is early by choice: its code that takes coins for construction, research and trade is redone in stage 5.

Each stage is one or more goals. A stage is done when the game is playable, tests pass, and the spec describes what was built.

### Stage 0: groundwork

- Delete processed events and finished jobs after a few days (T1).
- Store "free first building used" in a player state table, not by counting ledger rows. Not in player settings, which players can change.
- Move trade expiry and the offline limit to real time.
- Add a **world settings** table for values an admin changes while the game runs (tariff, spreads, price factors). Today all of these are constants in `game-config.ts`.
- Separate the real clock and the game clock clearly in server code, so each new timer picks one deliberately.

Do not do the earlier ledger work (netting collections, continuous jobs, expiry): stage 5 removes the need.

### Stage 1: map chunks and level of detail

- Cut terrain into chunks (32 x 32 to start) and load only those near the camera. Raise the 128 x 128 limit and generate a larger test map.
- Zoomed out: hide icons and sprites, and draw clusters as one symbol with owner colour and counts, worked out in the client for now.
- Apply changes from events instead of refetching lists (T23).

Done when a map ten times the area pans smoothly on desktop and phone. Measure before and after. The server still sends every building and army until stage 4d.

### Stage 2: money and banks

- Coins stop being an item. They exist only as balances of **bank accounts** in the database, keyed by holder and bank. No bank means the default account.
- Default account: limit 250,000, not tied to a building, cannot be raided.
- Bank buildings have their own capacity. Each player's money in each bank is a separate row, so deposits in other players' banks later need no new model.
- Every payment in coins (market, construction, research, trade offers) asks which account pays. Coins in a trade move between accounts at once, with no convoy.
- Museum income and other coin income go to a chosen account.
- **Raids:** attacking a bank takes a share of the coins in it, credited to the attacker.
- **Server tariff:** a daily real-time charge on every balance, 0 by default.
- A desktop-only admin page: tariff, money supply, coins created and destroyed per day, and a price index.
- Coins keep the journalled ledger. It is low volume and worth auditing.

A tariff only removes money. Mild inflation also needs money to flow in faster than it flows out, so the admin page must show both, or there is nothing to steer by.

### Stage 3: market

- Price = the present stock curve x a **price factor** per commodity. Spread configurable per commodity.
- Admin controls (desktop only): factor, a drift towards a target over time, spread, and adding or removing stock.
- Price history, stored and charted.
- Trial of an outside commodities API, fetched hourly by the server, behind a switch:
  - Map each commodity to a real series, scale its percentage change, limit the step, and pull the factor slowly back towards 1.
  - Keep the last factor when the service is unreachable.
  - No provider is chosen. Its terms, rate limits, hourly coverage and price must be checked first, and some goods (potatoes, fish) may have no usable series.

**Risk to design against:** players can read real prices before the game updates and trade on certain knowledge. Apply changes with a random delay and smoothing, keep the spread larger than a typical hourly move, or replay a past stretch of real data instead of live data. Sales to the market create coins, so a price spike also inflates: cap what one player can sell per day if needed.

### Stage 4: world process

The risky stage, so it changes structure and no rules.

- **4a.** Merge the API and worker into one process with the command queue. Behaviour is unchanged, and the world lock stops mattering.
- **4b.** Load the world once and keep it. The military state already holds armies, battles, convoys and buildings in one object, so keep it between commands instead of rebuilding it. While economy commands still write to the database directly, reload the entities they touched.
- **4c.** Write back only what changed, under the persistence rules above. Move the command runner from `battles/` to `world/`.

- **4d.** Send buildings, armies and convoys by area, from memory: a client subscribes to the chunks it looks at. A player's own things are always known, as compact summaries, and the server sends cluster summaries for far views. Every "what may this player know" decision goes in **one server function**, which filters by area now and by sight in stage 7. Sight rules and decoys already exist in the engine (`military/sight.ts`).

Done when traffic does not grow with things that are off screen, a command no longer loads the world, a restart at any moment loses nothing a player was told had happened, and a test proves it by killing and restarting the process.

### Stage 5: economy inside the simulation

The biggest job. The engine already holds the formulas, but much behaviour lives in server services as database queries (`buildings/`, `logistics/`, `research/`, `trade/delivery.ts`). It moves into the engine as operations on world state, one system at a time:

1. Production and collection, with continuous production accrued rather than run as jobs.
2. Construction, repair, upkeep, population and income.
3. Manufacturing and research.
4. Storage, convoys and the goods side of trade and market.

Then:

- Goods leave the ledger. History keeps only what players care about, with a set life. `ledger:verify` covers money, plus new consistency checks on the world.
- **Caps:** at most 20,000 of each good in the main inventory. Anything more needs a storage building. Decide per source what happens to overflow (see 6.3).
- Offered goods are set aside in the simulation before an offer goes live.
- Remove the old tables and server services as each system moves. No system keeps two writers.

Engine tests replace most integration tests of these systems.

### Stage 6: storage and logistics

- Each producer can name a store to **deliver to** and a store to **draw from**, separately, within range. These links replace the collect and supply switches on warehouses.
- **Scheduled convoys** between warehouses and larger stores: what, how much, how often, and a minimum to leave behind.
- The inventory view keeps the total of everything with a filter per store.

### Stage 7: military, paths and fog of war

- Fixed ticks for active areas, pathfinding over terrain (path searches in a worker thread if they stall the loop), and encounters found as armies move instead of calculated ahead.
- Fog of war, switched on in the one visibility function from stage 4d.

### Stage 8: characters, then detailed units

- Characters on real time with a fast tick, sent only to those nearby.
- Detailed unit simulation only where there is something to see or fight.

### Later: deposits in other players' banks

Possible any time after stage 2, best after raids have been played. Owners open a bank to deposits and set a daily real-time tariff. Decide what a raid takes from depositors, whether an owner can close or demolish a bank with deposits in it, and how depositors are warned about tariff changes.

### 6.3 Questions to settle

Each has a proposed answer, used unless you say otherwise.

| Stage | Question                                                                                     | Proposed                                                   |
| ----- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 0     | Are armies and convoys "NPC units" that follow simulation speed?                             | Yes. Only characters are exempt                            |
| 2     | Is the server tariff a charge on coin balances, or a tax on transactions?                    | A charge on balances                                       |
| 2     | Are raided coins credited at once, or carried home by the army where they can be taken back? | At once, first                                             |
| 2     | How much does a raid take? What if the attacker's account is full?                           | A share per strike; what does not fit stays                |
| 2     | What happens to coin income when the account is full?                                        | Sales are refused; other income is lost                    |
| 3     | Live real prices, or delayed or replayed ones?                                               | Delayed and smoothed                                       |
| 5     | Can the main inventory be raided?                                                            | No, as now                                                 |
| 5     | What if a delivery or collection exceeds 20,000?                                             | The rest stays where it is                                 |
| 5     | Do units and trophies count towards the cap?                                                 | No                                                         |
| 6     | Without a delivery link, where does output go?                                               | It stays in the producer, collected as today near capitals |

### 6.4 Risks

- **Stages 4 and 5 are a rewrite of the server's middle.** Keep each step playable, and do not mix in new mechanics.
- **Two writers** during the move is the likeliest source of lost or doubled goods.
- **Balance** at 1x has not been played. Tune numbers as separate goals once a stage's mechanics settle.
- **One process** is a limit eventually. Chunks give the boundary to split along, but do not split before measuring.
