# Milestone 5 proposal: military movement

Status: **approved 2026-12-30.** Kept as a historical record; [specification.md](specification.md) describes what was actually built.

The owner accepted every recommendation, with one change to D8: the counts already shown in the inventory are enough, so a full building gets **a small icon on the map and nothing else**. There is no count in the menu and no reordering of the Buildings tab (section 9). Animated collection to capitals goes in the [long-term register](backlog.md).

Relevant spec sections: 12.3 to 12.6, 17.2, 17.3, 18.5, 20.6 and 21. It also covers two items from the [long-term register](backlog.md): **U3** (shorter resource bar) and **U4** (full storage alerts).

Acceptance criterion (spec 26):

> Players can form different army compositions, deploy groups from military buildings and observe them moving around the world.

- [1. Summary and decisions](#1-summary-and-decisions)
- [2. Scope](#2-scope)
- [3. How movement works](#3-how-movement-works)
- [4. Forming and changing armies](#4-forming-and-changing-armies)
- [5. Database](#5-database)
- [6. API and live events](#6-api-and-live-events)
- [7. Client: armies](#7-client-armies)
- [8. Client: resource bar (U3)](#8-client-resource-bar-u3)
- [9. Client: full storage alerts (U4)](#9-client-full-storage-alerts-u4)
- [10. Testing](#10-testing)
- [11. Work plan](#11-work-plan)
- [12. Risks](#12-risks)
- [13. Looking ahead to battles](#13-looking-ahead-to-battles)
- [14. Spec and register changes](#14-spec-and-register-changes)

---

## 1. Summary and decisions

Players take units out of a barracks or outpost to form an **army**, send it anywhere on the map, and watch it travel. Armies can be stopped, redirected, split, merged and put back into a garrison. They cannot fight until Milestone 6.

There is one new table. Units keep moving through the ledger, and movement uses the existing clock and scheduler.

A player's path through the milestone: recruit 20 infantry, deploy 15 of them, order the army to an outpost 20 tiles away, change its destination on the way, and station it there about 3 game hours later.

### Decisions needed

"Go with your recommendations" is a valid answer. **D1, D2 and D3 matter most**, because they change how the game plays.

| #   | Question                                           | Recommendation                                                                                                                                                                   |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Does terrain affect armies?                        | **No.** They travel in a straight line, across water and mountains too. The spec asks for no complex pathfinding. Terrain costs and boats go in the register.                    |
| D2  | What do other players see of an army?              | Its owner, position, route and **total size**, but **not its composition**. The whole map is visible to everyone today, and there is no fog of war.                              |
| D3  | How fast are armies?                               | About 7 tiles per game hour for 20 infantry, so crossing the 64-tile map takes about 9 hours. See [3.2](#32-speed).                                                              |
| D4  | Which changes can be made to an army in the field? | Split, merge, and move units between a garrison and an army. Only while standing still, and within 1 tile of each other.                                                         |
| D5  | Does an army enter a garrison by itself?           | No. It waits beside the building until told to. Entering automatically is easy to add if this proves tedious.                                                                    |
| D6  | Is there military research?                        | Yes, one project: **Military Logistics**, +20% army speed. It was left out of Milestone 4 because nothing used it.                                                               |
| D7  | U3: what does "top 3 resources" mean?              | **Three that the player pins**, starting with wood, iron and copper. Showing the largest amounts would make the bar reshuffle as numbers change, and would hide the scarce ones. |
| D8  | U4: how loud is a full storage alert?              | A marker on the map and a count in the menu. No pop-up messages.                                                                                                                 |

I have also assumed:

- a limit of 20 armies per player, so that nobody fills the map with one-soldier armies;
- armies are named automatically ("Army 3"), and renaming waits for named capitals in Milestone 7 (G16), which needs the same rules;
- armies need no food, fuel or upkeep, which the spec rules out for the MVP.

---

## 2. Scope

### In scope

- Forming, moving, redirecting, stopping, splitting, merging and garrisoning armies.
- Speed from composition and size, and one research project.
- Armies on the map, an army panel, and a Military menu.
- U3 and U4.

### Out of scope

| Item                                              | Where it belongs                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------- |
| Encounters, battles, joining, retreat and pursuit | M6. The spec lists them under army commands, but they need combat |
| Defence bonus near capitals, sieges               | M7                                                                |
| Terrain costs, roads, boats, fog of war           | Register, after the MVP                                           |
| Routes with several stops, patrols                | Register                                                          |
| Changing the instant factory to garrison transfer | Register (G2), as decided for M4                                  |
| Choosing the building before the tile (U2)        | Register. Not requested here                                      |
| Unit definitions and garrisons                    | Already built in M4                                               |

---

## 3. How movement works

### 3.1 Position

Positions are in tiles, with decimals. The centre of tile (25, 53) is (25.5, 53.5).

An army stores the leg it is on: where it started, where it is going, when it left and when it arrives. Its position at any moment follows from those (spec 12.4):

```text
progress = (now − departure) / (arrival − departure), kept between 0 and 1
position = start + (destination − start) × progress
```

Nothing is written while an army travels, and nothing is sent to browsers either. Each client calculates the same positions from the game clock, so pausing and speeding up work without extra code. A standing army has the same start and destination.

An army whose arrival time has passed counts as arrived at once, even if the worker is behind. This is the rule buildings, jobs and research already follow.

### 3.2 Speed

The spec's formula, with settings in `GAME_CONFIG`:

```text
speed = base × average mobility × 1 / (1 + 0.05 × ln(1 + units)) × research bonus
base  = 8 tiles per game hour
```

| Army                    | Tiles per hour | Time for 20 tiles | With Military Logistics |
| ----------------------- | -------------- | ----------------- | ----------------------- |
| 1 infantry              | 7.7            | 2 h 35 min        | 2 h 10 min              |
| 20 infantry             | 6.9            | 2 h 53 min        | 2 h 24 min              |
| 100 infantry            | 6.5            | 3 h 5 min         | 2 h 34 min              |
| 20 cavalry              | 12.5           | 1 h 36 min        | 1 h 20 min              |
| 10 tanks                | 5.0            | 4 h               | 3 h 20 min              |
| 20 infantry and 5 tanks | 6.5            | 3 h 5 min         | 2 h 35 min              |

The average means a few tanks barely slow a large army, and cavalry speeds tanks up. The alternative is moving at the pace of the slowest unit. I would keep the spec's average and look at it again when balancing.

Speed is fixed when the order is given. Composition cannot change on the way, and research finished during a journey applies from the next order.

### 3.3 Orders

| Order    | Effect                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------- |
| **Move** | Starts a new leg from the current position. Given to a moving army, it is a redirect. No separate command |
| **Stop** | The army stands where it is at that moment                                                                |

The server locks the army, works out its position, saves the new leg and schedules `ARMY_ARRIVAL`. A destination must be on the map and different from the current position.

A redirect leaves the previous arrival event behind. The handler compares the event's time with the army's current arrival time and ignores it if they differ, the way overtaken research events are ignored today. On a real arrival it notifies the owner.

---

## 4. Forming and changing armies

Every change is a movement of units between two holders, and at least one of them is an army:

| From     | To       | Meaning                                      |
| -------- | -------- | -------------------------------------------- |
| Garrison | New army | Deploy. The army appears at the building     |
| Army     | New army | Split. The new army stands in the same place |
| Garrison | Army     | Reinforce                                    |
| Army     | Army     | Merge, or move some units across             |
| Army     | Garrison | Station                                      |

One function handles all five, with the same rules: both belong to the player, armies stand still, buildings are finished, and the two are within 1 tile of each other (`armyInteractionRange`). An army left with no units is disbanded.

**Units go straight from one garrison to another only by army**, as promised in Milestone 4. Units finished in a factory still need a garrison first.

**Ledger.** Each army has its own account, of the `ARMY` type that already exists. Moving units is an ordinary balanced transaction, so `pnpm ledger:verify` covers armies and units cannot be duplicated or lost.

**An army is not itself an asset.** The spec suggests an `asset_instance_id`. Its own list of unique assets (9.1) does not include armies, they cannot be traded in the MVP, and what has value is the units inside. Leaving it out avoids creating and destroying an asset for every split and merge.

---

## 5. Database

One migration, `0005_armies`. Existing worlds keep working; no reset is needed.

```text
armies
  id, world_id, owner_player_id
  number                integer       "Army 3", counted per player
  inventory_account_id  uuid          UNIQUE, an ARMY account
  status                active | disbanded
  start_x, start_y      double precision   tiles
  destination_x, _y     double precision   tiles
  departure_at          timestamptz   game time
  arrival_at            timestamptz   game time; same as departure when standing
  created_at            timestamptz   real time
  UNIQUE (world_id, owner_player_id, number)
  CHECK  (arrival_at >= departure_at)
```

- **Moving or standing** is worked out from `arrival_at`, not stored, so it can never be out of date.
- `active_battle_id` and `pursuit_target_army_id` from the spec arrive with Milestone 6.
- Disbanded armies are kept, because the ledger history refers to them.

| List             | New values                                                         |
| ---------------- | ------------------------------------------------------------------ |
| Ledger types     | `ARMY_DEPLOYED`, `ARMY_UNITS_MOVED`                                |
| Scheduled events | `ARMY_ARRIVAL`                                                     |
| Research         | `military_logistics`: 60 points, 100 wood and 50 iron, +20% speed  |
| `GAME_CONFIG`    | base speed, size coefficient, interaction range, armies per player |

**Lock order:** buildings by id, then armies by id, then balances. The army limit is checked under a lock on the player's account row, so two simultaneous deployments cannot both take the last place.

---

## 6. API and live events

| Route                       | Purpose                                                                |
| --------------------------- | ---------------------------------------------------------------------- |
| `GET /api/armies`           | Every army in the world. `units` is included for the player's own only |
| `POST /api/armies`          | `{ from, units }`: deploy from a garrison or split an army             |
| `POST /api/armies/transfer` | `{ from, to, units }`: reinforce, merge or station                     |
| `POST /api/armies/:id/move` | `{ x, y }`                                                             |
| `POST /api/armies/:id/stop` | Stand still. Replaces the spec's `cancel-movement`                     |

`from` and `to` are `{ type: "building" | "army", id }`. The spec's `reinforce`, `retreat` and `pursue` routes concern battles and arrive in Milestone 6.

New refusals, 409 unless noted: `ARMY_MOVING`, `ARMY_NOT_MOVING`, `ARMY_LIMIT_REACHED`, `ALREADY_THERE`, `OUTSIDE_WORLD` (400), and `ARMY_NOT_FOUND` (404). Existing codes such as `OUT_OF_RANGE`, `NOT_A_GARRISON` and `INSUFFICIENT_ASSETS` are reused.

| Event                 | Sent to  | Content                                     |
| --------------------- | -------- | ------------------------------------------- |
| `world.army.changed`  | Everyone | Public army: owner, size and current leg    |
| `world.army.removed`  | Everyone | Id of a disbanded army                      |
| `player.army.changed` | Owner    | Id only; the client reloads the composition |

Hiding composition (D2) is done by the server, which never sends it to other players. A determined player could still estimate it from an army's size and speed.

---

## 7. Client: armies

**On the map**

- One banner icon per army, gold for own and red for others, growing slowly with size (spec 17.3) and never too small to see when zoomed out.
- Own moving armies show a line to their destination. For other players' armies, the line appears when selected.
- Icons move every frame, and each one is kept and updated. Buildings are currently all redrawn on every change (T10), which would be too slow here.

**Selecting.** Clicking an army selects it instead of the tile. Several armies often stand in one place, especially beside a garrison, so the tile inspector gains an **Armies here** list. That way each one can be reached.

**Moving.** Two ways: press **Move** and click the map, or right-click the map with an army selected (right-click was reserved for this in Milestone 2). While choosing, a line follows the pointer with the distance and travel time. Escape cancels. Clicking a tile that holds a building aims for its centre, so that an army sent to an outpost can enter it.

**Army panel**

- _Own:_ composition, speed, destination and time left; Move, Stop, Split, and Merge or Station when something is in range.
- _Others:_ owner, size, and whether it is moving.

**Elsewhere**

- **Garrison inspector:** a Deploy form with a quantity per unit type, showing the speed of the army it would make.
- **Military menu**, replacing the disabled entry: every own army with its size, status and time left, each a link to the map.
- **Inventory, Units tab:** lists armies beside buildings under "Where they are".

**Art:** one placeholder army banner, in a new sheet so that existing art is not touched.

---

## 8. Client: resource bar (U3)

The top bar lists every resource, plus fuel once there is any. It overflows on phones and will get worse with each new resource.

- The bar shows the **three pinned resources** and a **View all** button.
- View all opens the Inventory on its Resources tab, which already lists everything with amounts and income. I suggest no second list.
- That tab gains a pin button on each row. Pinning a fourth replaces the one pinned longest ago.
- Pins are saved in the browser, separately for each account. They would not follow a player to another device. The unused `preferences` column on `player_settings` can hold them later if that matters.

Hiding the rest does not hide shortages: build and production costs already highlight anything the player cannot afford.

---

## 9. Client: full storage alerts (U4)

A full mine, rig or lumbermill stops producing. Only buildings outside a capital's range normally fill up, since the others are collected every hour, and those are the ones players forget.

- **Map:** a small amber marker on each own full building, with a minimum size when zoomed out, like the owner flags.
- **Menu:** the number of full buildings beside "Inventory".
- **Inventory, Buildings tab:** full buildings move to the top. They are already highlighted there, with a Collect button.

**No server work is needed.** The client knows what a building holds and how fast it fills, so a new engine function, `storageFullAt`, gives the moment it will be full. The map compares that with the game clock, as it does for construction progress, so markers appear on time without a message from the server. They disappear when the building is collected.

Nobody else sees the markers, because other players' contents are never sent.

---

## 10. Testing

**Unit tests (engine):**

- position before, during and after a leg, and after redirecting midway;
- speed for the compositions in 3.2, with and without research;
- `storageFullAt` agrees with `accrueProduction`: not full just before, full at that moment.

**Integration tests**, each followed by the ledger audit:

- the full path: recruit, deploy, move, redirect, arrive, station;
- an arrival while the worker is stopped is correct before and after it catches up;
- a redirect makes the old arrival event do nothing;
- split and merge conserve every unit, and an emptied army is disbanded;
- two simultaneous deployments of the same soldiers: exactly one succeeds;
- two simultaneous deployments at the army limit: exactly one succeeds;
- changing a moving army, or one out of range, is refused;
- another player sees size but never composition, and cannot give orders.

**Browser:** the full path at high speed, with a second player watching the same army; overlapping armies; pins and storage markers; a phone-sized window.

---

## 11. Work plan

One commit or more per step.

| #   | Step                 | Main pieces                                                                |
| --- | -------------------- | -------------------------------------------------------------------------- |
| 1   | U3 and U4            | Pinned resources; `storageFullAt`, map markers, menu count                 |
| 2   | Engine rules         | Position, speed, settings and Military Logistics. All unit-tested          |
| 3   | Armies on the server | Migration; deploy, split, merge, station; visibility rules                 |
| 4   | Movement             | Move, stop, arrival event, live events                                     |
| 5   | Map                  | Army icons, routes, selection, choosing a destination                      |
| 6   | Panels               | Army panel, deploy form, Military menu, Units tab                          |
| 7   | Checks and docs      | Browser walkthrough with two players; spec, register, README and CLAUDE.md |

U3 and U4 come first because they are small, independent and useful straight away. After step 4 everything works through the API, which is a natural point to pause.

---

## 12. Risks

| Risk                                                          | Mitigation                                                                                           |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **Units duplicated or lost** between buildings and armies     | One function for every movement, always through the ledger, audited after each test                  |
| **Clicks become ambiguous** with armies, buildings and tiles  | Armies first, then tiles, plus the "Armies here" list                                                |
| **Straight lines look odd** over water                        | Accepted for the MVP (D1). The leg format can later hold several legs, for routes that avoid terrain |
| **Garrisons still have no limit**, so armies can hide in them | Harmless without combat. Raise it when planning M6                                                   |
| **Armies have nothing to do** until Milestone 6               | Expected. Moving units between distant outposts is the only use for now                              |

---

## 13. Looking ahead to battles

Not part of this milestone, but it shaped the design.

The spec proposes checking all armies for encounters every 60 game seconds. Because armies move in straight lines at constant speed, the exact moment two of them come within range can instead be **calculated when an order is given**, and scheduled as an event like everything else. That would miss no encounters, even when the worker is late or the game runs at 1000× speed, and needs no repeated scanning. I will propose it in the Milestone 6 plan. Storing complete legs, as above, is all it needs.

---

## 14. Spec and register changes

Written as each step is built, with rows in the edit log (section 30).

- **11.1:** Military Logistics.
- **12.2 to 12.6:** moving units between garrisons; the five changes; speed settings; orders.
- **17:** armies on the map, the resource bar and storage alerts.
- **18.5, 18.9:** the `armies` table, and why it has no asset instance; the arrival event.
- **20.6, 21:** routes and events.
- **26:** retreat, pursuit and joining battles stay in M6.

In the register, U3 and U4 are removed once built. Terrain and boats, fog of war, routes with several stops, and automatic garrisoning are added once you have confirmed the decisions above.
