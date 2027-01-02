# Alpha World: persistent multiplayer strategy game (MVP, 16 players)

## Documentation suite
Start at docs/README.md: it says which document answers what. Read the ones that matter for your task, not all of them.
- docs/gameplay/: the rules as players meet them (buildings and land, production, logistics, military, trade)
- docs/configuration/: server settings, GAME_CONFIG, every field of the definitions, modding examples
- docs/architecture/: the world process, clock, data, simulation, live events, client, operations. Read README.md and world-process.md before changing the server.
- docs/economy.md: market, admin levers, and every rule about who pays and where goods and coins go
Comments like "(spec 8.13)" in the code refer to the archived specification. docs/README.md has a table of where each section went. In new comments name the document, e.g. "(docs/economy.md)".

## Stack
TypeScript throughout. Client: React + Phaser + Vite. Server: Fastify + Socket.IO.
PostgreSQL + Drizzle, Zod validation, Docker Compose.

## Architecture rules
Documents are named relative to docs/.
- Modular monolith: apps/client, apps/server, apps/shared, packages/game-engine, packages/db.
  Package names are @vanguard/* (project codename: Vanguard).
- game-engine holds all game rules and must not import Phaser, React or HTTP code.
- Server is authoritative; the client never decides validity.
- One process changes the world, one turn at a time (architecture/world-process.md). Commands use `runInWorld`, other changes to the world `inTurn`, pages `readWorld`, and never one inside another. Publish live events only inside those or `transact`.
- The world is in memory (architecture/data.md). Read it with `memoryOf` or the loaders; change it with `addRow` and `changeRow`, which the turn saves together at its end. Before a statement that reads or refers to what the turn changed, call `saveChanges(tx)`. Its rows are frozen: copy before calculating on one. A timer with `isRoutine` works in memory alone and is saved up to 5 s later, so it must give the same result when it happens again after a crash: no chance, no wall clock.
- Clients only know the area they look at (architecture/realtime.md). Whatever changes a building, army, convoy or battle calls `publishChange` or `publishBattle`; who is told is decided in apps/server/src/visibility. Client code that needs the whole world needs a request of its own.
- Rules never use Date.now(). Every timer follows the game clock or the real clock, chosen on purpose (architecture/clock.md).
- All asset movement goes through `postTransaction` and balances. The journal keeps coins, trophies and buildings; of goods and units there are daily totals, and events for 30 days (architecture/data.md).
- Buildings, units, terrain and recipes are data-driven definitions, not classes.
- When adding new features or mechanics, always be as data-driven and adaptable as possible. We are aiming for highly compossable gameplay elements. Allow capabilities or conditions to be attached / configured abitrarily on building definitions, research outcomes or production bonues will be a huge win for extensibility

## Keeping the documentation
Explain all key decisions and architectural choices. Update the matching document in the same commit as the change; docs/README.md ("Keeping it right") says which one. Describe what is and why, not what was: git has the history.
Keep one home for each fact and link to it. Check non-trivial claims against the code.
docs/backlog.md is the action register: add any deferred choice or future idea, and remove items as completed. Undecided rules, and rules you chose without review, go in its section 5.
Notes in docs/archive (the old specification included) are out-dated and no source of truth. They may help to investigate changes of old milestones, but avoid them until relevant.

## MVP reliability stance
Use DB transactions for transfers; the queue of the world replaces row locks. Aim for "unlikely loss or
duplication". No stress tests or idempotency hardening for the MVP.

## Commands
pnpm dev | pnpm test | pnpm typecheck | pnpm lint | pnpm db:migrate | pnpm db:seed | docker compose up -d db
- `pnpm ledger:verify` audits coins and ownership against the journal, and all goods against their totals.
- `pnpm world:verify` has the running server compare its memory with the database. Stop the server before editing the tables of the world by hand.
- `tsx tools/replay-world.ts <file>` plays a copy of a world on, with orders chosen by lot. Two versions of the code must write the same file if only the structure changed (architecture/operations.md).
- `pnpm battle:sim "infantry=100" "cavalry=60"` fights two armies many times with the current definitions (see tools/battle-sim.ts for options).
- `pnpm reset [--new-map | --seed <s>] [--yes]` deletes ALL local progress and starts over. Only run it when the owner asks.
- New migration: `pnpm db:generate --name <change>` (never edit an applied migration).
- World: `pnpm map:generate` (writes maps/alpha-world/*.tmj), `pnpm world:import [--replace]`; db:seed imports it if missing. Both refuse while a server runs.
- Postgres runs on host port 5433 (dev db `vanguard`, test db `vanguard_test`).
- pnpm is in %LOCALAPPDATA%\pnpm\bin; prepend it to PATH in Bash if `pnpm` is not found.
- For the preview pane, use the `vanguard-api` + `vanguard-client` launch configs
  (`pnpm dev` stalls Vite under the preview harness, though it works in a terminal).

## Workflow
- Work goes goal by goal, as the owner prompts. There are no milestones; do not start unasked work.
- Plan first for anything touching the ledger, clock, or battles.
- Run typecheck and tests before calling anything done. Commit per logical step.
- Update "Current status" when a goal changes what it says.
- Tests cover mechanics, not content. Adding or re-pricing a definition that fits the schema must not break a test: never assert the full list of buildings, units or research, and read costs and rates from the definitions.
- Check the last few git commit messages to see any changes made where you were not a co-author
- Once your work has been completed, if all tests are passing and there are no merge conflicts or conflicts with uncommited or staged changes, please merge into main branch (if not already working on main)

## Art conventions
Provisional (architecture/client.md): 32x32 tiles, 16x16 resource icons, one spritesheet per category in
apps/client/public/assets/, ids mapped to frames by assets/manifest.json. Placeholder art comes from
`pnpm assets:placeholder`. Presentation data stays in the client, never in shared definitions.

## Current status
The MVP is reached (owner's decision, 2027-01-01). Milestones 1 to 8 are complete and the remaining roadmap is dropped.
Transition plan stages 0 (groundwork), 1 (map in chunks, levels of detail), 2 (money and banks) and 3 (market prices) are complete, 2027-01-01. Stage 4 (world process) is complete: one process with a queue, the world in memory, timers from the world, sending by area. Stage 5 (economy inside the simulation) is complete: goods outside the journal, routine work saved every 5 s, the rules in the engine, the cap and the keep. Stage 6 (storage and logistics) is complete, 2027-01-02: links to stores, convoy schedules, escorts, item limits, the recovery centre. Stage 7 (military, paths and fog of war) is next; start it only when the owner asks. Its path finding is done (2027-01-02, architecture/simulation.md): convoys and armies go round water and mountains, legs turn at `via` points, terrain `blocks` movement classes, encounters are still predicted. The engine takes `route` and `march` finders and goes straight without them.
Goods go by themselves only to a store that `deliveryStores` finds: the chosen one, or warehouses nearby that collect. Capitals do not collect (gameplay/production.md).
Capitals and connected outposts hold land (gameplay/buildings-and-land.md), and nobody else can build there. It is derived from the buildings and never saved: ask `loadLand` (apps/server/src/territory/service.ts). Clients get it with `area.changed`.
A store that is destroyed or changes hands must go through `forgetStore` (apps/server/src/logistics/links.ts), which ends its links and schedules.
A building that is destroyed, changes hands or is taken down must also go through `endTradeOrders` (apps/server/src/trade/orders.ts).
Cancelling and taking down buildings, trade orders, buying missing materials, the research queue and the market tax are complete, 2027-01-02.
Nothing is scheduled: a timer is read from the world, and its handler must change what it was read from (architecture/world-process.md).
Coins are in bank accounts, never in a store: pay and receive them with `payOut` and `deposit` in apps/server/src/bank/accounts.ts.
The main inventory takes at most 20,000 of each item. Whatever brings goods to a player asks `loadMainRoom` or `requireRoom` first; what was taken from others goes through `storeLoot`.
Construction, repairs and research are paid with `payForOrder` (apps/server/src/logistics/sources.ts), which follows the player's choice of store and account (economy.md, Payment and reception).
Market prices step in real time in a task of the server (`advanceMarket`). Keep every spread above `maxStepPercent`, or trading back and forth pays.
Architecture findings and the staged transition plan (section 6): docs/architecture-review.md.
The logistics and commerce overhaul (warehouses, convoys, trading posts, market, crops and animals) is complete, 2026-12-31.
Ten buildings with general abilities (auras, upkeep, tolls, recovery, sight, exhibits, limits; docs/archive/wonders-plan.md) are complete, 2026-12-31.
The interface was redesigned (docs/ui-plan.md, architecture/client.md), 2027-01-01. New screens use the pieces in apps/client/src/ui, and must work at 375 px: check phone and desktop.
A change that ends or restarts an aura in the database must call `closeSurroundings` first (architecture/clock.md).
The specification was replaced by the documentation suite, 2027-01-03.
Mechanics matter more than balance for now: keep numbers in the definitions, and do not spend time tuning them.
Open questions and anything postponed are in docs/backlog.md, the long-term register.
Passwords are stored plain text for development (PASSWORD_SCHEME=plain); switch to scrypt before any public deployment.
