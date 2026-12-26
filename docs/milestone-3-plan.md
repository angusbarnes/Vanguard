# Milestone 3 proposal: assets and buildings

Status: **approved and implemented, 2026-12-26** (written 2026-12-20). Kept as a historical record;
[specification.md](specification.md) describes what was actually built and is the document to maintain.

The owner accepted all recommendations (Q1 to Q7) with one change: automatic collection runs **once per game hour**
instead of every 5 minutes, alongside manual "collect all" buttons.

Spec sections this builds on: 5 (game clock), 6.5 (placement), 7 (buildings), 8 (production, inventory and collection), 9 (assets and ledger), 18.3/18.4/18.9 (tables), 19 (scheduler), 20.3/20.4 (API), 21 (realtime), 23.1 (transaction safety) and 24 (tests).

Milestone 3 acceptance criterion (spec 26):

> Players can construct mines and lumbermills, accumulate resources, collect resources and inspect their inventories.

---

## 0. Summary for review

Milestone 3 builds the four systems every later milestone depends on:

1. **The game clock.** One virtual clock per world, which can be sped up or paused. Every rule reads game time from it.
2. **The asset ledger.** Accounts, balances and unique asset instances, plus an immutable double-entry journal. Every movement of anything of value goes through one service.
3. **Buildings.** Data-driven definitions, placement validation, construction paid for through the ledger, and construction timers completed by a database-backed event scheduler in the worker.
4. **Production and collection.** Building output is calculated lazily from elapsed game time, with storage caps. Players collect manually, and automatic collection depends on decision Q1 below.

On the client it adds:

- a resource bar and game clock in the HUD;
- build and collect actions in the tile inspector;
- building sprites on the map;
- Buildings and Economy panels.

**I plan to plan first and then ask, as CLAUDE.md requires for the ledger and the clock.** Sections 2 and 3 are that plan. Please check them most carefully.

### Decisions I need from you

These are summarised here and explained in section 10. Each has a recommended default, so "go with your recommendations" is a valid answer.

| #   | Question                                                                                                  | My recommendation                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Automatic collection needs capitals, which are planned for Milestone 7. How should Milestone 3 handle it? | **Bring a minimal capital forward.** It provides the collection radius only; defence bonus and sieges stay in M7.                       |
| Q2  | What does a new player start with?                                                                        | A starting grant of resources, plus a **free, instant first capital** placed where the player chooses.                                  |
| Q3  | Lumbermill placement rule                                                                                 | On or next to a tile with a wood deposit. The player picks which deposit it harvests, and only one lumbermill can harvest each deposit. |
| Q4  | Can a mine switch to a different deposit after it is built?                                               | Not in the MVP. To change, build another mine.                                                                                          |
| Q5  | Can construction be cancelled, and is anything refunded?                                                  | No cancellation in Milestone 3.                                                                                                         |
| Q6  | Are the provisional balance numbers (section 4.3) acceptable?                                             | Yes, as placeholders tuned with the admin speed control.                                                                                |
| Q7  | Should other players' buildings appear on the map?                                                        | Yes. Type, owner and status are public. Inventories are private.                                                                        |

---

## 1. Scope

### In scope

- The game clock: database record, engine maths, server service, an admin control for speed and pause, and client synchronisation.
- Asset definitions, synced from code into the database, covering fungible resources and unique buildings.
- Asset accounts of types PLAYER, BUILDING and SYSTEM. ARMY and ESCROW are only reserved in the enum.
- Balances, unique asset instances, transactions and journal entries, all accessed through a single ledger service.
- A ledger verification tool that checks the balances add up to the journal.
- Building definitions for **mine** and **lumbermill**, plus **capital** if Q1 is accepted.
- Placement validation, construction (paying costs through the ledger), and construction timers.
- `scheduled_events` and the worker's event processor.
- Building inventories with storage caps, and production calculated from elapsed game time.
- Manual collection: per building and "collect all".
- Automatic collection, depending on Q1.
- REST endpoints from spec 20.3/20.4 that Milestone 3 needs, and the Socket.IO building and asset events.
- The client UI listed above.
- Unit, integration and invariant tests.
- Spec updates and edit log.

### Out of scope (later milestones)

| Item                                                                        | Milestone                          |
| --------------------------------------------------------------------------- | ---------------------------------- |
| University, factory, barracks, bank, outpost                                | M4, M8                             |
| Recruitment                                                                 | M4–M5                              |
| Capital defence bonus, sieges, destruction                                  | M7                                 |
| Trading and escrow accounts                                                 | M8                                 |
| Admin UI. Milestone 3 only adds the admin API endpoints needed for testing. | M9                                 |
| Territory claims (open question in spec 30.1)                               | —                                  |
| Building damage                                                             | Not planned for the MVP (spec 7.3) |
| Idempotency keys for player commands (out of scope by project instruction)  | —                                  |

---

## 2. The game clock (plan first)

### 2.1 Model

There is one `game_clock` row per world. These are the fields from spec 5.1:

```text
game_clock
  world_id           uuid PK → worlds
  anchor_real_time   timestamptz   real instant of the last adjustment
  anchor_game_time   timestamptz   game instant at that same moment
  speed_multiplier   numeric(10,4) e.g. 1, 60
  paused             boolean
  updated_at         timestamptz   real time (audit)
```

The current game time is calculated by a pure function in `game-engine`:

```text
gameNow = paused ? anchor_game_time
                 : anchor_game_time + (realNow − anchor_real_time) × speed_multiplier
```

### 2.2 Decisions

- **D1. Game time is stored as `timestamptz`, not as a number.** A world's clock starts at the real time of its creation, so at 1× speed game time reads like a real date. That keeps logs and the admin view readable.
  - Every game-time column is documented as game time.
  - `created_at`, `updated_at` and `processed_at` are always **real** time, kept for auditing.
  - All arithmetic is done in integer milliseconds.
- **D2. The engine never reads a clock.** Engine functions take `now: GameTime` as an argument.
  - The server has a small `WallClock` interface (`now(): Date`), injected through the app context.
  - In production it wraps the system clock. Tests inject a manual clock and can step time forward instantly, with no sleeps or flaky timing.
  - This keeps the rule "rules use game-clock time, never `Date.now()`" enforceable: the lint ban extends to the server's rule modules.
- **D3. Read the clock row inside each command's transaction, with no cache.** A primary-key lookup costs microseconds. Reading it in the transaction means a command and the clock always agree, and there is no cache to invalidate when an admin changes speed. A cache can be added later if profiling shows it is needed.
- **D4. Changing speed or pausing re-anchors in one transaction:**
  1. Lock the row.
  2. Compute `gameNow` with the old settings.
  3. Set `anchor_game_time = gameNow` and `anchor_real_time = realNow`.
  4. Apply the new speed or paused state.

  Game time never jumps.

- **D5. Scheduled events remain correct when speed changes.** Events are stored with a due **game** time, so speeding up the clock brings them due sooner in real time. No rescheduling is needed.

### 2.3 API and synchronisation

- `GET /api/world` and the socket `session.ready` event return `clock: { gameTime, speedMultiplier, paused, serverRealTime }`.
- New socket event `world.clock.changed` is sent to the `world:{id}` room when an admin changes speed or pauses.
- **Client:** a small `GameClockModel` records `gameTime` and `performance.now()` when it syncs, then extrapolates using the speed multiplier. It re-syncs on reconnect and on `world.clock.changed`. Construction countdowns and "pending production" estimates use it.
  - The client never uses its own estimate to decide anything; it is for display only (spec 5.3).
- **Admin API:**
  - `GET /api/admin/clock`
  - `PUT /api/admin/clock { speedMultiplier?, paused? }`

  The admin user needs these to test 2-hour constructions in minutes.

- The worker also gets a configurable environment default, so dev databases can start at a higher speed if wanted. The default is 1× (spec 5.2).

---

## 3. Assets and the ledger (plan first)

This follows spec section 9 closely. The guiding rule is that **nothing changes a balance or an owner except the ledger service, inside a database transaction.**

### 3.1 Tables (migration `0002_game_clock_and_assets`)

```text
asset_definitions
  id               text PK          stable code, e.g. 'iron', 'mine' (spec "code")
  name             text
  category         text             'resource' | 'building' (later: 'unit', 'item', 'instrument')
  asset_class      enum             'fungible' | 'unique'
  is_tradeable     boolean
  is_stackable     boolean
  properties       jsonb
  source           text             'static' (synced from code) | future: 'runtime'
  retired_at       timestamptz null

asset_accounts
  id               uuid PK
  world_id         uuid → worlds
  account_type     enum  PLAYER | BUILDING | ARMY | ESCROW | SYSTEM
  owner_player_id  uuid null → players   (owning player for PLAYER/BUILDING/ARMY)
  system_key       text null             e.g. 'production', 'construction', 'grants', 'admin'
  created_at       timestamptz
  UNIQUE(world_id, system_key); UNIQUE(world_id, owner_player_id) WHERE account_type = 'PLAYER'

asset_balances
  account_id           uuid → asset_accounts
  asset_definition_id  text → asset_definitions
  quantity             bigint NOT NULL CHECK (quantity >= 0)
  PRIMARY KEY (account_id, asset_definition_id)

asset_instances
  id                   uuid PK
  asset_definition_id  text → asset_definitions
  account_id           uuid → asset_accounts      (current holder: the source of truth for ownership)
  instance_properties  jsonb
  status               text   'active' | 'destroyed'
  created_at           timestamptz

asset_transactions
  id               bigint identity PK
  world_id         uuid
  transaction_type text      'GRANT' | 'CONSTRUCTION' | 'PRODUCTION' | 'COLLECTION' | 'ADMIN_ADJUSTMENT' | ...
  actor_player_id  uuid null (null for the system/worker)
  reference_type   text null e.g. 'building'
  reference_id     text null
  description      text
  game_time        timestamptz   (game time of the operation)
  created_at       timestamptz   (real time)

asset_journal_entries
  id                        bigint identity PK
  transaction_id            bigint → asset_transactions
  account_id                uuid → asset_accounts
  asset_definition_id       text → asset_definitions
  quantity_delta            bigint            (non-zero)
  unique_asset_instance_id  uuid null → asset_instances
```

Indexes: journal entries on `(account_id, id)`, `(transaction_id)` and `(unique_asset_instance_id)`; transactions on `(reference_type, reference_id)`.

### 3.2 Decisions

- **D6. Definitions live in code and are synced into the table.**
  - Static definitions (resources, building types) stay in `@vanguard/shared` as data, like terrain, and are reviewed in git.
  - At API, worker and seed start-up they are upserted into `asset_definitions` and are never deleted: a removed definition is marked `retired_at`.
  - The table exists because:
    1. ledger rows need foreign keys to something;
    2. admins need to inspect definitions;
    3. future instruments such as company shares (spec 9.6) will be _created at runtime_, so the database has to be able to hold definitions that exist nowhere in code.
- **D7. Resource asset ids equal the resource ids already used by deposits** (`iron`, `copper`, `gold`, `wood`). The M2 `tile_resource_deposits.resource_id` column therefore needs no migration (spec 18.2 note).
- **D8. Quantities are whole units stored as `bigint`.** There are no fractions and no floats (spec 9.4). Fractional production is handled by time accounting instead (D13).
- **D9. SYSTEM accounts are journal-only and never hold a balance row.** Minting (production, grants) and burning (construction costs) are journal entries against SYSTEM accounts such as `system:production` and `system:construction`, whose running totals are simply negative or positive sums.
  - The consequence is that **`CHECK (quantity >= 0)` can hold on every balance row**, so the database itself guarantees invariant 3 ("quantities cannot become negative").
  - "Total iron in existence" is minus the sum of the production account's journal.
- **D10. Every transaction balances.** For each fungible asset in a transaction, the journal deltas sum to zero. A unique instance moves as a pair of entries, −1 from the old holder and +1 to the new, carrying the instance id.
  - A pure engine function `validateJournal(entries)` rejects any transaction that does not balance, before anything is written.
- **D11. Balances are updated by atomic statements.**
  - A debit is `UPDATE asset_balances SET quantity = quantity − $n WHERE account_id = $a AND asset_definition_id = $d AND quantity >= $n`. Zero rows updated means insufficient funds, and the whole transaction rolls back with a 409 `INSUFFICIENT_ASSETS`.
  - A credit is `INSERT … ON CONFLICT DO UPDATE SET quantity = quantity + $n`.
  - Postgres row locks make concurrent spends of the same balance serialise, so **a balance can't be spent twice** (invariant 1).
  - Entries are applied in a fixed order (account id, then asset id) so two transactions touching the same rows can't deadlock.
- **D12. The ledger is append-only at database level.** A trigger rejects `UPDATE` and `DELETE` on `asset_transactions` and `asset_journal_entries`.
  - Corrections are new `ADMIN_ADJUSTMENT` transactions with a mandatory reason (spec 9.5, 22.2).
  - Test resets use `TRUNCATE`, which row triggers do not block.
- **Ownership denormalisation.** `asset_instances.account_id` is the truth. `buildings.owner_player_id` (spec 18.4) is a copy kept for queries and indexes, and the ledger service updates both in the same transaction. A verifier check catches drift.

### 3.3 The ledger service

The ledger service lives in `apps/server/src/assets/ledger.ts`. Its shape:

```ts
postTransaction(tx, {
  worldId, type, actorPlayerId, reference: { type: 'building', id }, description, gameTime,
  entries: [
    { accountId, assetId: 'iron', delta: -50 },                 // fungible
    { accountId, assetId: 'mine', instanceId, delta: +1 },      // unique
  ],
}): Promise<{ transactionId }>
```

It validates the journal (D10), writes the transaction and its entries, then applies the balance and holder changes (D11). It must run inside a caller-supplied database transaction, so a construction or collection command is one atomic unit with its other writes (spec 23.1).

Helper functions built on it:

- `transfer(from, to, assets)`
- `mint(systemKey, to, assets)`
- `burn(from, systemKey, assets)`
- `createUniqueAsset(definitionId, holder)`
- `moveUniqueAsset(instanceId, to)`

### 3.4 Verification

`pnpm ledger:verify`, which is also run after every integration test, checks:

- for every non-system account and asset, the balance equals the sum of journal deltas;
- every unique instance's holder equals the account of its last journal entry;
- every transaction balances per asset;
- `buildings.owner_player_id` matches the building's instance holder.

This covers invariants 1, 3 and 5 of spec 24.3 continuously, not only in dedicated tests.

### 3.5 Read API (spec 20.4)

| Route                                 | Returns                                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/assets`                     | The player's own PLAYER account balances, plus the unique assets they hold (their buildings).                                                    |
| `GET /api/assets/accounts/:id`        | One account, only if the player owns it (their PLAYER account or one of their BUILDING accounts). Otherwise 404, so account ids can't be probed. |
| `GET /api/assets/transactions?cursor` | Paged ledger history touching any account the player owns, newest first.                                                                         |

Admin only:

- `POST /api/admin/assets/adjust { playerId, assets, reason }` creates an `ADMIN_ADJUSTMENT` transaction. It is useful for testing; the full admin UI is Milestone 9.

---

## 4. Buildings

### 4.1 Definitions (data, in `@vanguard/shared`)

```ts
{
  id: 'mine',                       // also its asset definition id
  name: 'Mine',
  description: '…',
  placement: {
    terrain: ['hills', 'mountains', 'desert', 'grassland'], // explicit list; restricted terrain must be listed
    requires: { kind: 'deposit-on-tile', resources: ['iron', 'copper', 'gold'] },
  },
  construction: { cost: { wood: 60, iron: 20 }, durationMinutes: 120 },   // game minutes
  production: {
    kind: 'deposit',                // output = chosen deposit's resource
    baseRatePerHour: { iron: 10, copper: 8, gold: 3 },
    storageHours: 12,               // capacity = round(rate × storageHours) (spec 8.2)
  },
  health: 100,
}
```

The registry validates definitions at start-up, as it already does for terrain and resources:

- the ids referenced exist;
- no building is allowed on `none` terrain;
- a building allowed on `restricted` terrain must list that terrain explicitly;
- costs are positive integers.

Presentation (sprites, colours) stays in the client manifest (CLAUDE.md art rule).

### 4.2 Placement rules (pure engine function `validatePlacement`)

The order follows spec 6.5:

1. The tile exists.
2. The terrain allows the building. Terrain with policy `none` (water) never does. `restricted` (mountains) does only if the building lists it, and in Milestone 3 only the mine does.
3. The building's own requirement is met:
   - **Mine:** the tile has a deposit of the resource the player chose, and the mine extracts that resource (spec 7.2: one resource at a time).
   - **Lumbermill (Q3):** the chosen wood deposit is on this tile or one of the 8 neighbouring tiles, and no other active lumbermill harvests it.
4. The tile has no other active building. This is enforced by a partial unique index, `UNIQUE(world_id, tile_x, tile_y) WHERE status <> 'destroyed'`, so two players racing for one tile can't both win; the loser gets a 409 `TILE_OCCUPIED`. The spec only asks for a plain index; I'm proposing a unique one because spec 6.5 already says one building per tile.
5. The tile is not inside **another player's** active capital radius. This only applies if Q1 brings capitals forward, and it is invariant 9.
6. The player can afford the cost. This is checked by the atomic debit (D11), not by a separate read that could go stale.

The client runs the same engine function from the shared definitions to grey out invalid options. The server re-runs it, and only the server's answer counts.

### 4.3 Provisional catalogue and numbers

All numbers are balancing placeholders and are intended to be tuned.

| Building        | Placement                                                                   | Cost                                   | Build time (game) | Output                                   |
| --------------- | --------------------------------------------------------------------------- | -------------------------------------- | ----------------- | ---------------------------------------- |
| Mine            | Tile with an iron/copper/gold deposit (hills, mountains, desert, grassland) | 60 wood, 20 iron                       | 2 h               | Iron 10/h, copper 8/h, gold 3/h, × grade |
| Lumbermill      | On or next to a wood deposit (not water or mountains)                       | 40 wood, 10 iron                       | 1 h               | Wood 12/h × grade                        |
| Capital (if Q1) | Any general terrain outside other players' radius                           | 300 wood, 150 iron, 50 copper, 25 gold | 6 h               | None. Collection radius 6.               |

Notes on the numbers:

- **Abundance multipliers** (spec 6.3): poor ×0.5, moderate ×1.0, rich ×1.5, exceptional ×2.0. Building efficiency is 1.0 for now; the field exists for research bonuses in M4.
- **Storage** is 12 hours of production: a moderate iron mine holds 120 iron (spec 8.2's example).
- **Starting grant (Q2):** 500 wood, 200 iron, 100 copper, 50 gold. That covers a few mines and lumbermills, and the free first capital.

### 4.4 Tables (migration `0003_buildings_and_events`)

```text
buildings  (spec 18.4)
  id                         uuid PK
  world_id                   uuid → worlds
  building_type              text            definition id
  asset_instance_id          uuid UNIQUE → asset_instances
  owner_player_id            uuid → players  (denormalised, see 3.2)
  inventory_account_id       uuid UNIQUE → asset_accounts (BUILDING account)
  tile_x, tile_y             integer
  configuration              jsonb           e.g. { resourceId: 'iron' } / { harvestTile: {x,y} }
  health                     integer
  status                     enum  under_construction | active | destroyed
  construction_started_at    timestamptz (game)
  construction_completes_at  timestamptz (game)
  last_production_at         timestamptz null (game)
  created_at                 timestamptz (real)

scheduled_events  (spec 18.9)
  id               bigint identity PK
  world_id         uuid
  event_type       text     'BUILDING_CONSTRUCTION_COMPLETE', …
  entity_type      text
  entity_id        text
  due_game_time    timestamptz
  status           enum  pending | processed | failed
  attempts         integer
  last_error       text null
  payload          jsonb
  idempotency_key  text UNIQUE      e.g. 'building:<id>:complete'
  created_at       timestamptz (real)
  processed_at     timestamptz null (real)
```

Indexes on `buildings`:

- the unique index on the tile (4.2 rule 4);
- `(owner_player_id)` and `(building_type)` (spec);
- a unique index on the harvested deposit for lumbermills, so a deposit has only one harvester.

Indexes on `scheduled_events`: `(status, due_game_time)` and `(entity_type, entity_id)`.

### 4.5 Construction: one atomic command

`POST /api/buildings { type, x, y, configuration }` runs a single database transaction that does the following:

1. Read the clock (D3) to get `gameNow`.
2. Load the tile, its deposits and nearby buildings, then run `validatePlacement`.
3. Create the BUILDING account and the unique asset instance, held by the player.
4. Post a `CONSTRUCTION` ledger transaction:
   - costs go from the player to `system:construction` (the atomic debit fails here if the player can't afford it);
   - the building instance is minted to the player.
5. Insert the building row: `under_construction`, with `completes_at = gameNow + duration`.
   - A unique violation on the tile index means another player won the race, so return 409 `TILE_OCCUPIED`.
6. Insert the scheduled event `BUILDING_CONSTRUCTION_COMPLETE`, due at `completes_at`.

After the commit, the server emits `world.building.created` (public data) to the world room and `player.assets.changed` to the player.

### 4.6 The scheduler (spec 19)

The worker gets a `process-scheduled-events` periodic task. It runs every 2 seconds of real time, which is configurable.

For each due event:

1. Open a transaction.
2. Claim the event with `SELECT … WHERE status = 'pending' AND due_game_time <= $gameNow ORDER BY due_game_time LIMIT 1 FOR UPDATE SKIP LOCKED`.
3. Run the handler registered for its `event_type`, using the same transaction.
4. Mark the event processed and commit.

How this behaves in failure cases:

- **Crash mid-handler:** the transaction rolls back and the event is retried, so nothing is lost (spec 19.4).
- **Handler throws:** the event's `attempts` and `last_error` are recorded in a separate transaction. After 5 attempts the event is marked `failed` and surfaced to admins.
- **Duplicate execution:**
  - Handlers check state, e.g. "already active" means do nothing.
  - `SKIP LOCKED` prevents two workers claiming the same event.
  - A processed event is never selected again (invariant 8).
- **Server offline for hours:** overdue events are processed on restart, oldest first.

The construction-complete handler sets the building to `active` and `last_production_at = construction_completes_at`. It uses the scheduled game time, **not** the time the worker processed the event, so worker lag never costs a player production.

**D14. Building status is read lazily.** An `under_construction` building whose completion time has passed is reported as `active` by the API even if the worker hasn't caught up. The worker then makes it permanent. Players never see "completed but not yet".

**D15. Events from the worker reach players via Postgres `LISTEN/NOTIFY`.** The worker is a separate process with no Socket.IO server.

- After committing, it sends `NOTIFY vanguard_events, '<small JSON>'`.
- The API process listens on that channel and forwards each message to the right Socket.IO room.
- This needs no new infrastructure. Payloads are kept under Postgres's 8 KB limit by sending ids and letting clients refetch when needed.

---

## 5. Production and collection

### 5.1 Production maths (pure engine, spec 8.5)

```text
ratePerHour   = baseRate(resource) × gradeMultiplier × efficiency
capacity      = round(ratePerHour × storageHours)
elapsedMs     = now − last_production_at
wholeUnits    = floor(ratePerHour × elapsedMs / 3 600 000)
space         = capacity − currentInventory
produced      = min(wholeUnits, space)
```

How `last_production_at` moves:

- **Not full:** it advances only by the time those whole units took, `ceil(produced × 3 600 000 / ratePerHour)` ms. The partial unit still in progress is kept.
- **Full** (`produced == space`): it moves to `now`. Production while full is discarded (spec 8.2).

**D13. Fractional output is carried as time, not as fractional quantities.** If a mine makes 10 iron per hour and is checked every 5 minutes, each check yields 0 or 1 iron without losing the remainder. Ledger quantities stay integers with no fractional carry column.

Rounding the time up means accumulated rounding can only ever _lose_ sub-millisecond production, never create it. Unit tests check that splitting a period into many small calculations never produces more than one large calculation.

### 5.2 When production is materialised

Spec 8.5 lists the moments when production is calculated. I propose separating **calculating** from **writing**:

- **Inspecting** a building, through `GET /api/buildings/:id` or the inspector, computes `pending` production for display **without writing anything**. This avoids writing a ledger transaction every time a player looks at a building.
- **Collecting** writes, in one locked transaction:
  1. Lock the building row (`FOR UPDATE`), which also serialises concurrent collectors.
  2. Calculate the production.
  3. Post one `COLLECTION` ledger transaction with entries `system:production → building account` (the minted output) and `building account → player account` (the collected amount).
  4. Update `last_production_at`.
- **Ownership changes** (M8 trading) and **admin operations** will call the same "materialise" step first.

### 5.3 Manual collection (spec 8.4)

| Route                                         | Behaviour                                                                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/buildings/:id/collect { assets? }` | Collect everything (default) or chosen amounts. Owner only. Returns the new building inventory and player balances.                            |
| `POST /api/buildings/collect-all`             | _(beyond the spec's list)_ Collect from every building the player owns, in one transaction, for the spec's "convenient option to collect all". |

### 5.4 Automatic collection (spec 8.3), depending on Q1

If capitals come forward (recommended), a worker task `auto-collect` runs every 5 minutes of real time (configurable). For each player it:

1. Finds their active production buildings within distance ≤ radius of one of their active capitals. Distance is measured from tile centre to tile centre, so the radius forms a circle.
2. Materialises and collects them all in **one ledger transaction per player per run**. Each run therefore writes at most 16 transactions, not one per building, which keeps ledger growth small: about 4,600 transactions a day at full occupancy.

If capitals stay in Milestone 7, the eligibility rule and worker task are still built and tested, but with no capitals they match nothing. Milestone 3 then ships with manual collection only.

---

## 6. Realtime events (spec 21)

| Event                                                | Room          | Payload                                                                                  |
| ---------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------- |
| `world.building.created` / `.updated` / `.completed` | `world:{id}`  | Public building view: id, type, owner id and display name, tile, status, completion time |
| `player.assets.changed`                              | `player:{id}` | The player's balances (small: four resources)                                            |
| `world.clock.changed`                                | `world:{id}`  | Clock state (2.3)                                                                        |

Sockets join `world:{id}` on connect; today they only join the player and session rooms. Private inventory data only ever goes to `player:` rooms.

---

## 7. Building and world read API

| Route                                       | Notes                                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /api/buildings`                        | My buildings, with effective status (D14), pending production and capacity.                                      |
| `GET /api/buildings/:id`                    | Full details for the owner; the public view for anyone else.                                                     |
| `GET /api/buildings/:id/inventory`          | Owner only: the building account's balances plus pending production.                                             |
| `GET /api/world/buildings?x&y&width&height` | Public building views in a bounding box (like `/api/world/tiles`), so all players see the same map (spec 28 #2). |
| `GET /api/world/tiles/:x/:y`                | Adds the tile's building (public view) to the existing response.                                                 |

Not implemented in Milestone 3: `POST /api/buildings/:id/destroy` (M7 / admin) and `/recruit` (M4–M5).

---

## 8. Client

- **HUD:**
  - Resource bar showing wood, iron, copper and gold with 16 px icons, live via `player.assets.changed`.
  - Game clock readout showing date and time, plus speed when it isn't 1×.
- **Map:**
  - A `buildings` layer of sprites drawn from a new placeholder sheet `assets/buildings/buildings.png`, generated by `pnpm assets:placeholder` and listed in the manifest.
  - Under-construction buildings get a scaffold overlay and a progress ring.
  - A small coloured flag separates my buildings from other players'.
  - Live updates from `world.building.*` events.
- **Tile inspector:**
  - **Empty tile:** a "Build" section listing the building types allowed here. Each shows cost, build time and expected output, and greys out with a reason if invalid or unaffordable. A mine asks which deposit to extract, and a lumbermill which wood deposit to harvest.
  - **My building:** status, a countdown, rate, an inventory bar against capacity, and a Collect button.
  - **Other player's building:** owner, type and status only.
- **Buildings panel** (left nav, M3 badge removed): a table of my buildings with status, location, pending output, "Collect" per row and "Collect all". Clicking a row centres the map on that building.
- **Economy panel:** balances and paged transaction history from `GET /api/assets/transactions`.
- **Admin users** also see a tiny clock control (speed, pause) in the HUD. This is a stopgap until the Milestone 9 admin UI.
- **Tile-first placement flow** (select a tile, then build) for Milestone 3. A "placement mode" that highlights valid tiles for a chosen building type is a polish item if time allows.

---

## 9. Testing

**Unit (game-engine):**

- clock maths: pause, speed change, re-anchoring continuity;
- `validateJournal`;
- production accrual: whole units, time carry, the capacity cap and discarding, "many small calculations never produce more than one big one", zero rate;
- `validatePlacement` for every rule and terrain policy;
- capital radius maths;
- building definition validation.

**Integration (real Postgres, manual wall clock):**

- construct, pay and complete after the clock is stepped forward, with the worker handler run directly;
- insufficient assets → 409, with no partial writes;
- **two players building on the same tile at the same time** (spec 24.2): exactly one succeeds;
- **one player sending two constructions at once** whose combined cost exceeds their balance: exactly one succeeds;
- **two collections from the same building at the same time** (spec 24.2): the total collected equals the production, once;
- **a building completing while its owner is offline**, i.e. the worker processes the event with no socket connected (spec 24.2);
- an event processed twice → one effect (invariant 8);
- a worker crash mid-event, simulated by a thrown error after writes → rolled back and retried;
- collecting another player's building → 404, and viewing another player's account → 404 (invariant 10);
- auto-collection eligibility (if Q1);
- clock speed change mid-construction → completion at the right game time.

**Invariants:** `ledger:verify` (3.4) runs automatically after every integration test file.

**Browser:** build a mine and a lumbermill, use admin speed-up to complete them, watch the inventory fill, collect, and check the HUD and Economy panel. With two players logged in, check that each sees the other's buildings.

---

## 10. Decisions needed (details)

**Q1. Automatic collection before capitals.** The spec puts automatic collection in Milestone 3, but it only applies within a capital's radius (8.3), and capitals are Milestone 7.

- **A. Manual only in M3.** The auto-collect code is built and tested but has nothing to act on until M7. This is the simplest, but the acceptance list item "automatic collection" is not demonstrable.
- **B. Minimal capital now (recommended).**
  - Capitals can be built and have a collection radius. Placement is blocked inside other players' radii (spec 6.5 rule 4), which is cheap to add and avoids grandfathering illegal buildings later.
  - No defence bonus, siege or destruction; those stay in M7.
  - This also gives new players a natural "found your settlement" first step.
- **C. Temporary rule.** For example, everything within N tiles of a player's first building is auto-collected, removed when capitals arrive. I don't recommend it, because it would be throwaway work.

**Q2. New player start.** I propose:

- a one-time `GRANT` ledger transaction on registration (500 wood, 200 iron, 100 copper, 50 gold);
- if Q1 is B, the first capital is free and completes instantly, placed anywhere valid.

There is no assigned spawn point: players choose where to settle. Spec 30.1 records starting positions as open. Free choice is simplest for 16 players on 64×64, and the placement rule stops anyone settling inside someone else's radius. Existing accounts (admin, test players) get the grant through the migration's backfill or on their next login.

**Q3. Lumbermill.** The spec says "on or adjacent to suitable forest", with output "based on the geographic resource grade". Only some forest tiles carry a graded wood deposit. I propose:

- a lumbermill harvests one chosen wood deposit on its own tile or one of its 8 neighbours;
- each deposit can be harvested by only one lumbermill.

Without that limit, eight mills could surround one exceptional forest tile and multiply its output. Alternatives: allow sharing; or count every forest tile as harvestable and grade bare forest as "poor".

**Q4. Re-targeting a mine.** A mine on a tile with both iron and copper extracts the one chosen at construction. I propose no switching in the MVP. Switching would be a small re-configure command later, probably with a delay.

**Q5. Cancelling construction.** Not in Milestone 3. If you want it, I suggest a 50% refund through the ledger.

**Q6. Numbers.** Section 4.3. Everything is in the definitions and can be changed without migrations.

**Q7. Visibility.** Other players' buildings, owners and construction status are public, because the world is shared. Inventories, balances and production rates are private. Is anything more secret than that, such as hiding owner names?

---

## 11. Work plan (one commit or more per step)

| #   | Step                    | Main pieces                                                                                                                                                                                                                  |
| --- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Game clock              | Engine maths and tests; `game_clock` table; `WallClock` injection; clock service; `/api/world` and `session.ready` fields; admin clock endpoints; client `GameClockModel` and HUD clock                                      |
| 2   | Asset core              | Asset definitions with code→DB sync; accounts, balances, instances, transactions and journal; append-only trigger; ledger service; `validateJournal`; `ledger:verify`; starting grant; admin adjust endpoint; `/api/assets*` |
| 3   | Building rules          | Shared building definitions and registry validation; `validatePlacement`; production maths; capital radius (Q1) — all pure and unit-tested                                                                                   |
| 4   | Buildings and scheduler | Buildings and `scheduled_events` tables; construction command; worker event processor and completion handler; NOTIFY relay to Socket.IO; world room                                                                          |
| 5   | Collection              | Manual collect and collect-all; auto-collect task (Q1); building and world read API                                                                                                                                          |
| 6   | Client                  | Resource bar; building sprites and placeholder art; inspector build and collect; Buildings and Economy panels; admin clock control                                                                                           |
| 7   | Hardening and docs      | Concurrency integration tests; browser walkthrough with two players; spec updates (5, 7, 8, 9, 18.3/18.4/18.9, 19, 20.3/20.4, 21) and edit log; README and CLAUDE.md status                                                  |

Steps 1–3 can be reviewed on their own, before any UI exists. If you'd like a checkpoint, I can pause after step 3 and show you the ledger and rules with their tests before building on them.

---

## 12. Risks and mitigations

| Risk                                                              | Mitigation                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ledger growth.** Every collection writes rows.                  | Inspection doesn't write (5.2); auto-collect writes one transaction per player per run; journal rows are small. At target scale (16 players, about 1,000 buildings) this is tens of thousands of rows a day, trivial for Postgres. Archiving can come post-MVP. |
| **Deadlocks** between concurrent ledger transactions              | Fixed lock order (D11); short transactions; the building row is locked before its balances.                                                                                                                                                                     |
| **Worker lag** delaying completions                               | Lazy effective status (D14); production counts from the scheduled time; 2 s polling.                                                                                                                                                                            |
| **Clock bugs** distorting all time-based rules                    | Pure, heavily tested maths; one re-anchor path; tests drive time explicitly through `WallClock`.                                                                                                                                                                |
| **Definitions in code drifting from definitions in the database** | One-way sync at start-up (D6); a definition is never deleted, only retired; the ledger references ids that always exist.                                                                                                                                        |
| **Client and server disagreeing on placement validity**           | The client uses the same engine function for display only; the server re-validates.                                                                                                                                                                             |
| **Large worker-to-API notifications**                             | Payloads limited to ids and small views (D15).                                                                                                                                                                                                                  |
| **Balance feels wrong**                                           | All numbers are data; admin speed control and asset adjustment make playtesting quick.                                                                                                                                                                          |

---

## 13. Spec changes this milestone will make

Each change goes in the relevant section plus an edit-log row in section 30:

- 5: clock implementation, D1–D5
- 7: definition format and initial catalogue numbers
- 8: production maths, D13, and when production is materialised
- 9: ledger implementation, D6–D12
- 18.3, 18.4, 18.9: implemented tables
- 19: event processor
- 20.3, 20.4: implemented routes
- 21: new events and the NOTIFY relay
- 30.1: resolved questions removed and new ones added
