# Running and controlling a server

## Environment

Read once at start from the environment, or from `.env` in the repository root. The schema is
[apps/server/src/config.ts](../../apps/server/src/config.ts); a bad value stops the server with a message.

| Variable                 | Default             | What it does                                                                                                                 |
| ------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | see `.env.example`  | The PostgreSQL database                                                                                                      |
| `TEST_DATABASE_URL`      | see `.env.example`  | Used by the integration tests only. They empty it                                                                            |
| `API_HOST`, `API_PORT`   | `127.0.0.1`, `3000` | Where the server listens. Keep it local behind a reverse proxy                                                               |
| `LOG_LEVEL`              | `info`              | Level of the JSON logs                                                                                                       |
| `PASSWORD_SCHEME`        | `plain`             | How **new** passwords are stored. `plain` is for development only: **set `scrypt` before anybody else can reach the server** |
| `COOKIE_SECURE`          | `false`             | `true` when served over HTTPS, so that the session cookie is never sent without it                                           |
| `WORLD_KEY`              | `alpha-world`       | The world this process runs, and its map: `maps/<key>/<key>.tmj`                                                             |
| `INITIAL_GAME_SPEED`     | `1`                 | Speed of a world when it is **created**. Later changes are made in the game                                                  |
| `EVENT_POLL_INTERVAL_MS` | `2000`              | How often the server looks for timers that are due (at least 100). Lower is smoother at high game speeds, for more work      |
| `SAVE_INTERVAL_MS`       | `5000`              | How long routine work may wait in memory before it is saved. `0` saves it at once ([why](../architecture/world-process.md))  |
| `SEED_ADMIN_USERNAME`    | `admin`             | The first admin, created by `pnpm db:seed` if missing                                                                        |
| `SEED_ADMIN_PASSWORD`    | see `.env.example`  | Its password. Change it before seeding a server that others can reach                                                        |

Stored passwords say which scheme they use, so switching needs no migration. Old ones keep their scheme, though: after
switching a server that had real users, have them register again or reset them.

## Commands

| Command                                        | What it does                                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `docker compose up -d db`                      | Starts PostgreSQL on port 5433, with the databases `vanguard` and `vanguard_test`            |
| `pnpm dev`                                     | Server and client, both reloading on changes                                                 |
| `pnpm db:migrate`, `pnpm db:seed`              | Brings the tables up to date; creates the admin and imports the map if they are missing      |
| `pnpm world:verify`                            | Has the **running** server compare its memory with the database                              |
| `pnpm ledger:verify`                           | Checks balances and ownership against the journal and the daily totals                       |
| `pnpm map:generate`                            | Writes a new map file ([Maps](#maps))                                                        |
| `pnpm world:import [--replace]`                | Loads the map file into the database. Refuses while a server runs                            |
| `pnpm reset [--new-map \| --seed <s>] [--yes]` | **Deletes all progress** of the local database and starts over, on the same map or a new one |
| `pnpm battle:sim "infantry=100" "tank=10"`     | Fights two armies many times with the current definitions ([below](#testing-the-balance))    |
| `pnpm assets:placeholder`                      | Writes placeholder art for files that are missing                                            |

Only one server can run a world: it holds a lock in the database, and a second one refuses to start. Stop the server before you
edit its tables by hand, because it would not see the changes and could overwrite them.

## Admin controls while the game runs

An admin is a player whose role is `admin`. They get an admin window in the game, and these routes. All need the session of an
admin, and everything they change is logged.

### Clock: `PUT /api/admin/clock`

`{ "speedMultiplier": 10 }` and `{ "paused": true }`, or both. The speed goes from 0.01 to 3600.

- Everything in game time follows at once: construction, movement, battles, collection. Game time never jumps.
- **Real-time rules don't follow**: market steps, offer expiry, the 12 hours of collection, the tariff. See the
  [table of the two clocks](../gameplay/README.md#two-clocks). At 100×, producers fill up in 7 real minutes, while prices move as
  slowly as before.
- Pausing stops the game clock only. Players can still give orders and trade, and the market keeps moving.

### World settings: `PUT /api/admin/settings`

`{ "changes": { "marketTaxPercent": 2 }, "reason": "Too much money about" }`. The reason is kept with the change.

| Setting               | Default                              | Range    | Effect                                                                        |
| --------------------- | ------------------------------------ | -------- | ----------------------------------------------------------------------------- |
| `serverTariffPercent` | `GAME_CONFIG.serverTariffPercent`: 0 | 0 to 100 | Share of all coins in every account that is taken each midnight UTC           |
| `marketTaxPercent`    | `GAME_CONFIG.marketTaxPercent`: 0.5  | 0 to 100 | Share of the money of each market order that goes to the treasury             |
| `marketDrift`         | `true`                               | yes/no   | Whether prices move at random. Off, they only return to normal or to a target |

Setting one overrides `GAME_CONFIG` for this world from then on, even if the default changes later.

### Market: `PUT /api/admin/market/:assetId`

Any of `price`, `target`, `spread` and `stock`, with a reason. What each does to the economy, with recipes for common aims, is in
[economy.md](../economy.md#what-an-admin-can-do).

### Goods and coins: `POST /api/admin/assets/adjust`

`{ "playerId": "…", "assets": { "iron": 5000, "coins": -100 }, "reason": "…" }` gives (positive) or takes (negative) resources, items and
coins of a player's main inventory and accounts. Not units. Given coins go above the limit of the account if need be. There is no button for
this yet: call it from the console of a browser in which you are signed in as an admin, for example
`fetch('/api/admin/assets/adjust', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ … }) })`.
The ids of players are in `GET /api/players`.

The **clock, settings, economy and market** do have a place in the admin window.

### Watching: `GET /api/admin/economy`, `POST /api/admin/world/verify`

The first is the economy page: coins per player, created and destroyed per day, treasury and price index
([how to read it](../economy.md#reading-the-economy-page)). The second compares the memory with the database. A difference is a bug in
the server: it is logged, and the server goes on with what the database has.

## Maps

The map is a [Tiled](https://www.mapeditor.org/) file with two layers: terrain, and resource deposits with their grade.

1. `pnpm map:generate [--key alpha-world] [--width 128] [--height 128] [--seed <text>]`. The same seed gives the same map.
2. Open it in Tiled and change what you want, such as an _oregasmic_ deposit (×2.5), which is never generated.
3. `pnpm world:import`. With `--replace` it replaces the world, but only if nobody has played in it. Otherwise use `pnpm reset`.

What the generator makes is set in `DEFAULT_GENERATION_SETTINGS` in
[generation.ts](../../packages/game-engine/src/world/generation.ts): shares of terrain (water 14%, mountains 6%, hills 12%; of the
rest forest 32%, desert 14%), the chance of each deposit per terrain, and the weights of the grades. Mountains have better grades.

## Testing the balance

`pnpm battle:sim "infantry=50,field_artillery=10" "tank=8" --a dugIn,terrain=forest --b stance=assault --trials 500`

- Settings for each side: `dugIn`, `terrain=`, `stance=`, `cover=`, `capital=`.
- `--budget 10000` gives both sides the same value of raw materials and reads the numbers as shares.

## Before others can reach the server

This has not been done yet. At the least: `PASSWORD_SCHEME=scrypt`, `COOKIE_SECURE=true`, a new admin password, HTTPS in a reverse
proxy that also passes WebSockets, a database that only the server can reach, and daily backups
(see [operations.md](../architecture/operations.md#deployment)).
