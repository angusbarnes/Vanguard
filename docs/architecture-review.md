# Architecture review (2027-01-01)

Taken when the MVP was declared reached. Figures come from the development database (3 players, 819 buildings, 128 x 128 map, game speed 60, 112 game days of play) on one Windows machine with PostgreSQL in Docker. Nothing was load tested, and the client's frame rate was not measured.

**To act on this document, go to [section 6](#6-transition-plan).** It explains why, what and in which order. Sections 1 to 5 are the findings that led to it.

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
- **Documents:** the specification is 4,600 lines. Plans for finished work are now in `docs/archive/`.
- **Local clutter:** `.worktrees/` holds about 430 MB in two old worktrees whose branches are merged.

## 6. Transition plan

**Start here if you are picking this up.** Read 6.1 to 6.3, then your stage in 6.4, then its open questions in 6.5. Sections 1 to 5 are the evidence, measured once on 2027-01-01; re-check anything you rely on. The code paths named below were correct on that date.

How to work:

- Work goes goal by goal, when the owner asks. This plan is not permission to start a stage.
- Write a short plan for the stage (or part of it) and agree it before changing code. `CLAUDE.md` requires this for the ledger, clock and battles, which most stages touch.
- Read the matching sections of `docs/specification.md`. Where the spec and this plan disagree about the future, the plan is newer; the spec describes what is built. Update the spec, its edit log (section 30), open questions (30.1) and `docs/backlog.md` as you build.
- When a stage changes an architecture rule in `CLAUDE.md`, change the rule in the same goal.
- Update the status column in 6.3.

### 6.1 Why this path

**Where we were.** The MVP works: a persistent world with production, buildings, research, warehouses, convoys, trade, a market, armies and battles. The owner declared it reached and dropped the remaining milestone.

**Where the owner wants to go:**

- Much larger maps, where clients cannot draw every tile and depend on the server sending only what matters, at a suitable level of detail.
- Player-controlled characters (RPG style) moving about the world in real time.
- More detailed units and pathfinding.
- Mechanics driven by what is on the map that are simple to write and fast to run, with a developer experience closer to an ordinary multiplayer game.
- Banks, a livelier market, tariffs, and better storage and logistics (listed below).

**Why the present design cannot get there.** The database is where the world happens. Every command and event takes one lock, loads the whole world, changes it and writes a journal (sections 1 and 2): 0.47 s for a command that does nothing, about two actions a second, and 270 MB after 112 game days with three players. Moving characters and pathfinding need state that stays in memory whatever we do.

**What we decided.** One process keeps the world in memory and is its only writer. The database stores the world, and stays in charge of money, agreements and records.

**What we rejected, and why:**

| Alternative                                                                  | Why not                                                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Zone or area locks in PostgreSQL                                             | Adds deadlocks and boundary cases, still loads too much, and is thrown away once the world is in memory |
| Making the ledger cheaper (netting, expiry) and continuous jobs into accrual | Worth it only if we stayed database-centred. Goods leave the ledger in stage 5                          |
| Logging transactions to files                                                | Cannot commit together with the transfer                                                                |
| Snapshots plus a replayed command log                                        | More machinery than writing changed entities back, and harder to inspect                                |
| A job queue in the database for world timers                                 | A second writer of the world, which brings the locking back                                             |
| Splitting into several services or processes now                             | One process is enough until measured otherwise                                                          |

**Priorities, in order:** do not corrupt money or goods; keep the game playable after every step; show visible progress before the risky rewrite; avoid building things twice. **Not priorities:** keeping existing worlds, balance, and hardening beyond "unlikely loss or duplication".

### The owner's requirements

These are decisions of the owner. Everything else in this plan (limits on how they work, order, technology) is Claude's proposal unless the owner accepted it in 6.5.

- **Coins** leave item storage and are held in banks. A player chooses which bank to pay from. Banks can be raided. A players coin total sums across all their banks
- **Default account:** not tied to a building, limit of 250,000 coin balance. It cannot be raided.
- **Later:** banks can be opened to other players' deposits, so that newcomers have somewhere safe before they can defend their own bank. The bank's owner sets a tariff per real day.
- **Banks hold 10,000,000 each.** Later a treasury or central bank can hold up to 1,000,000,000 (backlog G51).
- **Raids** take coins in proportion to the damage done, so destroying a bank yields about half, credited at once. The rest is lost. Shelling from a distance takes nothing. While a bank is damaged or under attack, the coins in it are frozen for its owner.
- **Speed:** real time (1x) is the default and preferred. The speed mutation setting stays, as the simulation's tick speed for NPC units and production. It does not affect player characters, bank tariffs or trade offers. Costs, rates and times are to be re-balanced around 1x, as a goal of its own.
- **Main inventory:** at most 20,000 of any item. The rest must be in storage buildings that suit the goods.
- **Logistics:** producers can be told which store to deliver to and which to draw from, set separately, within reasonable range. This comes **in addition to** the automatic collecting and supplying of warehouses. Scheduled convoys between warehouses and larger facilities. The inventory view shows the total and can filter by warehouse.
- **Market:** more volatility than player trading alone gives. Admins can manipulate it (desktop interface only), spreads are configurable, and we trial a commodities API to mirror hourly real-world changes of known commodities, carefully scaled. (Replaced by simulated prices, 2027-01-01.)
- **Server tariff:** a percentage of each player's total coins, over all their accounts, charged once per real day. Set by the admin, default 0%. It is taken from the account with the highest balance first, and then from the next. The aim is mild inflation.
- **Client:** better levels of detail, with simple icons for clusters (for example, grouping a dense city of buildings into a single circle at high scales). The server sends each client only its share, which also makes fog of war easier.

### 6.2 Target design

**Test for where something belongs:** if it has a position or changes as time passes, the simulation owns it. If it is an agreement between players or a record of the past, the database owns it.

| Owner                          | State                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Simulation (one world process) | Buildings and their contents, main inventories, armies, convoys, battles, production, construction, research progress, later characters |
| Database                       | Players, settings, player state, bank accounts and coins, market stock and prices, trade offers, finished research, history             |
| Files                          | Terrain in chunks, definitions                                                                                                          |

The database still **stores** the simulation's state. It just stops being where the work happens.

**Persistence.** The world is loaded once and kept in memory. Changed entities are written back to ordinary tables:

- A player's command is committed before the player gets an answer.
- What time alone changes (production, movement) is written every few seconds. After a crash it is recalculated from the last written times, so such calculations must give the same result however late they run.
- A command that touches both sides (a market sale, a bank raid, a trade) writes the changed entities and the database rows **in one transaction**, and memory is updated only if it commits. There is one database and one writer, so no message queue or two-step protocol is needed.

**Commands and time.** Commands wait in one queue and run one at a time, so the world needs no row locks. Nothing slow (outside services, long searches) may run inside it. Timers are read from the entities themselves (`completesAt` and the like), so the world needs no rows in `scheduled_events`. The engine keeps jumping from one occurrence to the next. Fixed ticks arrive only when pathfinding and characters need them.

**Rules that stay:** game rules live in `packages/game-engine`, with no database, HTTP or UI code; time and randomness are passed in; the server decides validity; content is data.

**Two clocks.**

| Follows real time                                                                                                 | Follows simulation speed                                                |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Player characters, bank tariffs, server tariff, trade offer expiry, market price updates, time away from the game | Production, construction, research, armies, convoys, battles, NPC units |

Trade expiry and the offline collection limit follow real time since stage 0 (spec 5.6). "Time away" and "market price updates" are Claude's additions to the owner's list.

### 6.3 Order of stages

| Stage | Content                                 | Size | Needs | Status           |
| ----- | --------------------------------------- | ---- | ----- | ---------------- |
| 0     | Groundwork                              | S    |       | Done 2027-01-01  |
| 1     | Map chunks and level of detail          | M    |       | Done 2027-01-01  |
| 2     | Money and banks                         | L    | 0     | Done 2027-01-01  |
| 3     | Market                                  | M    | 2     | Done 2027-01-01  |
| 4     | World process, then sending by area     | L    | 0, 1  | 4a done, 4b next |
| 5     | Economy inside the simulation           | XL   | 4     | Not started      |
| 6     | Storage and logistics                   | L    | 5     | Not started      |
| 7     | Military on ticks, paths and fog of war | XL   | 4, 5  | Not started      |
| 8     | Characters, then detailed units         | XL   | 7     | Not started      |

**Why this order.** Stages 1 to 3 do not depend on the simulation (the map is read-only and money stays in the database), so they give features before the risky part. Sending by area waits for the world in memory simulation process, so that it is built once. Storage caps and new logistics wait for stage 5 for the same reason. Stage 2 is early by choice: its code that takes coins for construction, research and trade is redone in stage 5. The military comes after the economy because it needs terrain, buildings and supplies in memory, and characters need its ticks and paths.

**Suggested model and effort** (judgement, not measured). For any large stage, let Opus write the stage plan even if Sonnet builds it.

| Stage   | Model and effort                                    |
| ------- | --------------------------------------------------- |
| 0       | Sonnet, medium                                      |
| 1, 3, 6 | Sonnet, high (3 was built by Opus)                  |
| 2, 8    | Opus, high                                          |
| 4       | Opus, xhigh (4d: Sonnet, high)                      |
| 5       | Opus, xhigh for the first system; then Sonnet, high |
| 7       | Opus, xhigh                                         |

### 6.4 The stages

Paths are under `apps/server/src/` unless they start with another folder. A stage is done when its "done when" holds, typecheck, lint and tests pass, and the spec describes what was built.

#### Stage 0: groundwork

**Done 2027-01-01.** As built: spec 5.6, 18.4, 18.9, 19.3 and 22.5. Price factors are left to stage 3.

**Why:** small fixes that later stages depend on, and that stop the worst clutter now.

**Work:**

1. **Purge.** Add a worker task in `workers/tasks.ts` (next to the session purge) that deletes processed `scheduled_events` and finished `production_jobs` older than a few real days, in batches. Keep failed events. Check that nothing reads finished jobs first.
2. **Free first building.** `countFoundings` in `buildings/construction.ts` counts `FOUNDING` rows in the ledger. Replace it with a player state table (one row per world, player and building type), written in the same transaction as the founding. Not `player_settings`, which players can change. Founding must stay counted when the building is sold or destroyed. Be careful about the nuance that a player may found another free capital if all their capitals have been totally wiped from the map.
3. **Real time for two timers.** Trade offer expiry and the offline collection limit. The scheduler only knows game time, so it needs a way to hold real-time due dates, which must ignore pause and speed.
4. **World settings.** A table for values an admin changes while the game runs (tariff, spreads, price factors), with defaults from `apps/shared/src/definitions/game-config.ts`, and an admin route.
5. Make the two clocks distinct in server code, so that each new timer picks one on purpose.

**Done when:** old rows disappear by themselves, free buildings behave as before without reading the ledger, and changing game speed does not move an offer's expiry.

**Do not:** net collections, rework jobs or expire the ledger.

#### Stage 1: map chunks and level of detail

**Done 2027-01-01.** As built: spec 6.7 and 17.2. Measured on a 400 x 400 test map.

**Why:** a larger world is the first thing the owner wants to see, and most of this survives the later rewrite.

**Starting point:** `apps/client/src/state/useWorld.ts` loads the whole map at once, and `game/map/WorldMapData.ts` refuses anything partial. `MAX_TILE_REQUEST_AREA` (`apps/shared/src/schemas/world.ts`) is 128 x 128. `game/scenes/WorldScene.ts` makes one tile layer and one image per deposit, and redraws every building on any change. `game/placement.ts` reads nearby deposits from the client's map. `state/useGame.ts` refetches lists after events. The map generator is `tools/generate-map.ts`.

**Work:**

1. Serve and cache terrain and deposits in chunks (32 x 32 to start). Load those near the camera and drop far ones. Tile rows in the database may stay; chunking is about what is sent.
2. Make placement previews and tile cards cope with a chunk that has not arrived.
3. Draw per chunk, and update only the buildings that changed (T10).
   A whole-map overview at low resolution is sent once, or the zoomed-out map would have holes where chunks were dropped.
4. Zoomed out: hide icons and sprites, and draw building clusters as one symbol with owner colour and counts, worked out in the client for now.
5. Apply changes from events, or fetch the one thing that changed, instead of refetching lists (T23).
6. Generate a test map ten times the area, and measure frame rate and traffic before and after.

**Done when:** that map pans smoothly on desktop and at 375 px. The server still sends every building and army until stage 4d.

#### Stage 2: money and banks

**Done 2027-01-01.** As built: spec 9.8, 16.7, 18.13 and 22.6. Deposits in other players' banks are left for later (backlog G52).

**Why:** money that sits somewhere can be fought over, and a server-controlled sink manages inflation. Money is an agreement, so it stays in the database.

**Starting point:** coins are an item (`apps/shared/src/definitions/items.ts`), so they are in inventories, warehouses, building contents, convoys, raid spoils and trade offers. They come from market sales (`market/service.ts`) and museum exhibits (`buildings/income.ts`), and are spent on the market, in some costs (the fulfillment centre) and in trades. Costs are paid through `payFrom` with `purseOf` or `suppliesFor` (`logistics/sources.ts`). The bank building only opens the market.

**Work:**

1. **Accounts:** balances keyed by holder, bank building (none for the default account) and world. Deposits in another player's bank are then just a row where holder and bank owner differ. Keep movements in the journalled ledger: the volume is low and worth auditing.
2. Remove coins from the item system and from anywhere goods can be: caps, convoys, warehouse space, spoils.
3. Default account limit 250,000. Bank buildings get their own capacity in their definition.
4. Every payment in coins takes an account. Mixed costs take goods from stores and coins from the chosen account, in one transaction. Coins in a trade move between accounts at once, with no convoy.
5. Coin income goes to a chosen account.
6. Move money between one's own accounts (define the rule: anywhere, or only near a capital).
7. **Raids:** strikes on a bank take a share of each balance there and credit the attacker, through the military code (`packages/game-engine/src/military/`, `battles/`). Decide what destruction does with the rest.
8. **Server tariff:** charged once per real day on every balance, 0 by default, from world settings. Charge missed days after downtime exactly once.
9. Admin page, desktop only: tariff, money supply, coins created and destroyed per day, and a price index.

**Done when:** no coins exist outside accounts, every coin movement balances in `ledger:verify`, limits hold, and a raid and a tariff day are covered by tests.

**Watch:** a tariff only removes money. Mild inflation also needs money to flow in faster than it flows out, so the admin page must show both.

#### Stage 3: market

**Done 2027-01-01.** As built: spec 10.6, 17.16, 18.14, 19.3, 20.11 and 22.6.

**Why:** prices that only players move make a dull market with nothing to play.

**Changed from the plan (owner's decisions):** no outside commodities API. Prices drift by a random model with trends, seasons and a pull to normal, in steps of at most 0.8% per five minutes, and players' orders come on top without a limit. Merchants keep a modest stock, so goods on the market are no longer zero-sum.

**Left for later:** news that explains price moves (backlog G42).

#### Stage 4: world process

**4.0 and 4a done 2027-01-01.** As built: spec 4.3, with a table of who holds what before and after each step, 18.16, 19.3 and 21. **4b is next.**

**Why:** it removes the world reload and lock, and is the base for everything after. It is risky, so it changes structure and no game rules. It is not urgent for speed: most of the 0.47 s of section 2 was the network delay that 4.0 removed (spec 18.16). Characters, pathfinding and simpler mechanics are the reason.

**The approach (agreed 2027-01-01): write to memory and the database together, and move the reads one by one.** Some 45 files read world data, but few places write it: goods only change in `postTransaction` (`assets/ledger.ts`), buildings in 20 places, jobs and research in a handful. Each write goes through one world module, which changes the open transaction and memory. A read that still uses SQL stays correct, because the transaction sees the same change. Commands get one handle (time, buildings, contents, events, transaction), which is also the shape that stage 5 moves into the engine.

**Work, in order, each playable and merged by itself:**

- **4b. World in memory.** Load buildings and their contents, jobs, research, armies, convoys, active battles, main inventories, presence, clock and deposits once. Money, market, trades, trophies and history stay in the database.
  - Bring the world up to date in a transaction of its own, then run the command, so that a refused command has little to undo.
  - After a refusal, put back the values from before. After any other failure, including a commit whose outcome is unknown, load the world again.
  - Reads wait for the running turn, so nobody sees what is not committed.
  - Load again when the lock of the world was lost and is back (`claimWorld`). `world:import` and `db:seed` change a world from outside: make them refuse while a server runs, or tell it.
  - Armies, battles and convoys have the shape of the engine. Buildings keep that of their rows until stage 5 rewrites the code that uses them.
  - In the integration tests, compare memory with a fresh load after every turn. The same check becomes `pnpm world:verify`. About ten places in the tests edit tables directly and need a helper that loads the world again.
  - Remove the row locks.
- **4c. Timers from the world.** Work out what is due next from the entities, in one fixed order, and retire `scheduled_events`. Store the next due time only for the hourly collection and the daily tariff. Set a timer aside that keeps failing, and log it. Everything overdue happens before the next command; after a long downtime players see that the world is catching up.
- **4d. Send by area.** A client subscribes to the chunks it looks at and gets a snapshot, then changes. Every "what may this player know" decision goes in **one server function**, for the map, building details, battles and radio towers. It filters by area now and by sight in stage 7. Sight rules and decoys exist in `packages/game-engine/src/military/sight.ts`.
  - A moving army is sent to everyone who watches a chunk on its way, so nothing is tracked per tick before stage 7.
  - Placement checks and trade offers rely on knowing every building, so they need requests of their own.
  - The list of a player's own buildings stays as it is: stage 5 changes what is in it.

**Changed from the first plan:** saving every few seconds moves to stage 5, because goods go through the ledger until then, and battles get random ids, so that playing one again after a crash could contradict what players were told.

**Done when:** a command no longer loads the world, traffic does not grow with things that are off screen, and a test kills and restarts the process and finds nothing a player was told had happened to be lost.

#### Stage 5: economy inside the simulation

**Why:** map-driven mechanics become ordinary code over state in memory, and the routine journal disappears.

**Starting point:** formulas are in `packages/game-engine/src/economy/`, but much behaviour is database queries in `buildings/`, `logistics/`, `research/` and `trade/delivery.ts`.

**Work:** move it into the engine as operations on world state, one system at a time, removing the old path as each moves:

1. Production and collection, with continuous production accrued instead of run as jobs.
2. Construction, repair, upkeep, population and income.
3. Manufacturing and research.
4. Storage, convoys and the goods side of trade and market.

Then:

- Goods leave the ledger. History keeps only what players care about, with a set life. `ledger:verify` covers money, plus new consistency checks of the world. Change the ledger rule in `CLAUDE.md`.
- **Caps:** at most 20,000 of each item in the main inventory. Apply the overflow rules of 6.5.
- Offered goods are set aside in the simulation before an offer goes live.
- Replace most integration tests of these systems with engine tests.

**Done when:** no world state is changed except by the world process, and the cap holds on every way goods can arrive.

#### Stage 6: storage and logistics

**Why:** with a cap on the main inventory, where goods are and how they move becomes the game.

**Starting point:** warehouses collect and supply within a radius by switches (`logistics/`, spec 8.9); convoys are sent by hand (spec 8.10).

**Work:**

1. Each producer can name a store to **deliver to** and one to **draw from**, separately, within range. A link wins over the automatic collecting and supplying of warehouses, which stays for everything without one. Define what happens when a store is full, damaged, sold or destroyed.
2. **Scheduled convoys** between warehouses and larger stores: what, how much, how often, and a minimum to leave behind. Define behaviour when there is nothing to send or no room, and how they count against the convoy limit.
3. The inventory view keeps the total of everything, with a filter per store. Check 375 px.

**Done when:** a supply chain from producer through warehouse to factory runs without anyone touching it.

#### Stage 7: military, paths and fog of war

**Why:** real paths over terrain and hidden information need movement that is simulated, not calculated ahead.

**Starting point:** armies move in straight lines and encounters are calculated in advance (`packages/game-engine/src/military/simulation.ts`, `encounters.ts`, spec 13).

**Work:** fixed ticks for active areas; pathfinding over terrain (in a worker thread if searches stall the loop); encounters found as armies move; fog of war switched on in the visibility function from 4d. Keep battle rules unchanged unless the owner asks.

**Done when:** armies path around obstacles, players are sent only what they can know, and a busy world keeps its tick rate under a measured load.

#### Stage 8: characters, then detailed units

**Why:** the owner's long-term aim. **Work:** characters on real time with a fast tick, sent only to those nearby; detailed unit simulation only where there is something to see or fight. **Needs its own design first:** what characters do is not yet decided.

#### Later: deposits in other players' banks

Any time after stage 2, best after raids have been played. Owners open a bank to deposits and set a daily real-time tariff. Decide what a raid takes from depositors, whether an owner can close or demolish a bank with deposits in it, and how depositors are warned of tariff changes.

### 6.5 Questions to settle

Unless marked answered, the owner has not answered these. Each has a proposed answer: confirm it when planning the stage.

| Stage | Question                                                                                     | Proposed                                                                                                        |
| ----- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 0     | Are armies and convoys "NPC units" that follow simulation speed?                             | Answered: yes (2027-01-01)                                                                                      |
| 2     | Is the server tariff a charge on balances, or a tax on transactions?                         | Answered: a percentage of a player's total (2027-01-01)                                                         |
| 2     | Are raided coins credited at once, or carried home by the army where they can be taken back? | Answered: at once (2027-01-01)                                                                                  |
| 2     | How much does a raid take? What if the attacker's account is full?                           | Answered: by damage; what does not fit stays (2027-01-01)                                                       |
| 2     | What happens to coin income when the account is full?                                        | It spills into other accounts; then sales are refused, other income is lost                                     |
| 3     | Live real prices, or delayed or replayed ones?                                               | Answered: none, prices are simulated (2027-01-01)                                                               |
| 4b    | Should the present development world survive?                                                | Answered: yes (2027-01-01)                                                                                      |
| 4c    | After downtime, may players act before everything overdue has happened?                      | Answered: no, they wait while the world catches up (2027-01-01)                                                 |
| 4d    | Are players warned of armies that they are not looking at?                                   | Answered: of those whose way enters a chunk with a building of theirs, until fog of war (2027-01-01)            |
| 4d    | What does the far zoom show of others?                                                       | Answered: groups of buildings with owner and number, and battles, but no armies except those above (2027-01-01) |
| 4d    | Which world is 4d measured with?                                                             | Answered: 400 x 400 tiles, 16 players, 5,000 buildings, 500 armies (2027-01-01)                                 |
| 5     | Should some stores take only certain goods ("appropriate" storage), such as tanks for fuel?  | Ask the owner                                                                                                   |
| 5     | Can the main inventory be raided?                                                            | No, as now                                                                                                      |
| 5     | What if a delivery or collection exceeds 20,000?                                             | The rest stays where it is                                                                                      |
| 5     | Do units and trophies count towards the cap?                                                 | No                                                                                                              |
| 6     | Without a delivery link, where does output go?                                               | It stays in the producer, collected as today near capitals                                                      |

### 6.6 Risks

- **Stages 4 and 5 rewrite the middle of the server.** Keep each step playable, and do not mix in new mechanics.
- **Two writers** during the move is the likeliest source of lost or doubled goods.
- **Balance** at 1x has not been played. Re-balancing around it is a requirement (6.1) and a goal of its own, best after stage 5, when production has settled.
- **One process** is a limit eventually. Chunks give the boundary to split along, but do not split before measuring.
