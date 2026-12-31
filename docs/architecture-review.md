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
- **With unit simulations in memory:** the database holds orders and periodic snapshots, and memory is authoritative between them. After a crash the process replays from the last snapshot. The engine's injected time and seeds make that replay possible. It also means the API and worker can no longer both change the world: it becomes the single world process of section 2.

## 5. Other observations

- **The world's core sits in `battles/`.** `runInWorld`, used by collection and construction, is part of an 890-line military file. Move the command runner to `world/` when doing T22.
- **Large files:** `military/simulation.ts` (1,300 lines), `trade/service.ts`, `state/useGame.ts`. Split them when a goal takes you into them.
- **Before anyone else plays:** passwords are plain text, the seeded admin password is public in `.env.example`, the dev client is served to the local network (`vite --host`), and there is no backup, deployment or CI (T3, T6). Backups matter as soon as a save is worth keeping.
- **Documents:** the specification is 4,600 lines and there are twelve plan and note files. Plans for finished work could move to `docs/archive/`.
- **Local clutter:** `.worktrees/` holds about 430 MB in two old worktrees whose branches are merged.

## Suggested order

|     | Goal                                              | Effect                            | Effort          |
| --- | ------------------------------------------------- | --------------------------------- | --------------- |
| 1   | Purge old events and jobs; net collection entries | Stops most of the growth          | Small           |
| 2   | Client applies changes instead of refetching      | Much less traffic and server load | Small           |
| 3   | Continuous production without jobs                | Removes most events and lock use  | Medium          |
| 4   | Routine history expires                           | Bounded database                  | Medium          |
| 5   | Economy commands stop loading the world           | Raises the ceiling on players     | Medium to large |
| 6   | Zoomed-out stand-ins, map chunks                  | Needed for a bigger world         | Medium          |
