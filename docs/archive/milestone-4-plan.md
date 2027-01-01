# Milestone 4 proposal: research and manufacturing

Status: **approved 2026-12-30.** Kept as a historical record; [specification.md](specification.md) describes what was actually built.

The owner accepted every recommendation (D1 to D9) and added:

- simultaneous research, job queues, cancelling and a review of logistics go into a new [long-term register](backlog.md);
- the inventory needs more care now that there are more kinds of asset: tabs for resources, buildings, and units and equipment, or similar, using the real resource icons;
- a one-line command that resets everything, optionally with a newly generated world.

This builds on [milestone-4-notes.md](milestone-4-notes.md). Relevant spec sections: 7.2, 8, 9, 11, 12.1, 12.2, 18.5, 18.7, 19, 20.3, 20.8 and 21.

Acceptance criterion (spec 26):

> Players can unlock basic technologies, manufacture assets and recruit military units.

- [1. Summary and decisions](#1-summary-and-decisions)
- [2. Scope](#2-scope)
- [3. Game content](#3-game-content)
- [4. Jobs: manufacturing and recruitment](#4-jobs-manufacturing-and-recruitment)
- [5. Research](#5-research)
- [6. Storage, collection and unit transfers](#6-storage-collection-and-unit-transfers)
- [7. Database](#7-database)
- [8. API and live events](#8-api-and-live-events)
- [9. Client](#9-client)
- [10. Testing](#10-testing)
- [11. Work plan](#11-work-plan)
- [12. Risks](#12-risks)
- [13. Spec changes](#13-spec-changes)

---

## 1. Summary and decisions

Milestone 4 adds four buildings and two systems:

- **Jobs.** A building turns inputs into outputs over time. Factories manufacturing goods and barracks recruiting soldiers use the _same_ system.
- **Research.** Universities generate points towards one project at a time. Finished research raises production or unlocks recipes.

The ledger, scheduler, clock and placement rules stay as they are. There are two new tables.

A player's path through the milestone: build a university and a factory, research Advanced Manufacturing, refine crude oil into fuel, build a tank, and move it to a barracks.

### Decisions needed

"Go with your recommendations" is a valid answer. **D3, D5 and D6 matter most**, because they change how the game plays.

| #   | Question                                                  | Recommendation                                                                                                                  |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| D1  | How does research progress?                               | Points only, with no fixed duration. All of a player's universities work on one project, so more universities finish it sooner. |
| D2  | Can research or jobs be cancelled or switched?            | Not in this milestone, the same as construction.                                                                                |
| D3  | One job per building with a quantity, or a queue of jobs? | **One job with a quantity**, such as "recruit 20 infantry". This differs from the notes; see [4.3](#43-why-no-queue).           |
| D4  | Where do job inputs come from?                            | The player's central inventory, the same as construction.                                                                       |
| D5  | How do tanks get from a factory to a barracks?            | Instantly and free, but **only to a barracks or outpost within 6 tiles**. See [6.3](#63-moving-units).                          |
| D6  | Should crude oil be used?                                 | **Yes.** Factories refine it into fuel, and tanks need fuel. Nothing uses oil today.                                            |
| D7  | Which units come from where?                              | Barracks recruit infantry, and cavalry after research. Factories build tanks after research.                                    |
| D8  | Do capitals collect factory goods automatically?          | Goods yes, units never. Spec 12.2 rules out a global troop inventory.                                                           |
| D9  | Which of the spec's four research examples belong here?   | Improved Mining and Advanced Manufacturing. Military Logistics and Defensive Engineering would do nothing until M5 and M7.      |

I have also assumed that garrisons have no size limit, and that the Bank waits for trading in Milestone 8.

---

## 2. Scope

### In scope

- University, factory, barracks and outpost.
- Definitions for items, units, recipes and research, checked at start-up.
- Jobs, research, and moving finished units into a garrison.
- Production bonuses from research.
- Client: a Research panel, job controls in the tile inspector, and a tidier build menu.

### Out of scope

| Item                                                  | Where it belongs                                                              |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| Armies, deployment and moving units between garrisons | M5                                                                            |
| Combat use of unit statistics                         | M6. The statistics are defined and shown now                                  |
| Bank and trading                                      | M8                                                                            |
| Job queues, cancelling and refunds                    | Later, if playtesting shows a need                                            |
| Income for a player who has spent everything          | Balance pass. More things to buy makes this likelier, so it is worth watching |
| Deleting old processed events                         | Before alpha                                                                  |
| Territory claims                                      | M7 (suggested)                                                                |

Milestone 5 lists unit definitions and garrison accounts. Both are needed here, so they come forward.

---

## 3. Game content

All of this is data in `apps/shared/src/definitions/`. Numbers are placeholders.

### 3.1 Buildings

| Building   | Purpose                     | Cost                                  | Build time |
| ---------- | --------------------------- | ------------------------------------- | ---------- |
| University | 10 research points per hour | 150 wood, 80 iron, 40 copper, 20 gold | 4 h        |
| Factory    | Runs factory recipes        | 150 wood, 100 iron, 40 copper         | 4 h        |
| Barracks   | Recruits and stores units   | 120 wood, 40 iron                     | 2 h        |
| Outpost    | Stores units                | 80 wood, 20 iron                      | 1 h        |

All four can stand on any `general` terrain and need no deposit.

The building definition gains two optional capabilities:

```ts
research: { pointsPerHour: 10 } | null,
garrison: true | false,   // may store units
```

A factory needs no field of its own. Recipes say where they are made, so adding a recipe never means editing a building.

### 3.2 Items and units

| Item | Made from |
| ---- | --------- |
| Fuel | Crude oil |

| Unit     | Health | Attack | Defence | Mobility | Siege |
| -------- | ------ | ------ | ------- | -------- | ----- |
| Infantry | 10     | 4      | 5       | 1.0      | 1     |
| Cavalry  | 12     | 6      | 3       | 1.8      | 1     |
| Tank     | 60     | 30     | 25      | 0.7      | 12    |

Both are fungible assets. Resources, items, units and buildings share one set of ids, so the start-up check for duplicates covers all of them.

### 3.3 Recipes

| Recipe   | Made at  | Inputs (each)                         | Output     | Time (each) | Needs                  |
| -------- | -------- | ------------------------------------- | ---------- | ----------- | ---------------------- |
| Fuel     | Factory  | 20 crude oil                          | 10 fuel    | 30 min      | –                      |
| Tank     | Factory  | 100 iron, 40 copper, 20 gold, 10 fuel | 1 tank     | 4 h         | Advanced Manufacturing |
| Infantry | Barracks | 15 iron, 10 wood                      | 1 infantry | 10 min      | –                      |
| Cavalry  | Barracks | 25 iron, 20 wood, 5 gold              | 1 cavalry  | 20 min      | Cavalry Training       |

The tank is the spec's example recipe with fuel added (D6).

```ts
{
  id: 'tank',
  name: 'Tank',
  madeAt: ['factory'],
  inputs: { iron: 100, copper: 40, gold: 20, fuel: 10 },
  outputs: { tank: 1 },
  durationMinutes: 240,
  requiresResearch: 'advanced_manufacturing',
}
```

### 3.4 Research

| Research               | Points | Resources           | Needs           | Effect                     |
| ---------------------- | ------ | ------------------- | --------------- | -------------------------- |
| Improved Mining        | 40     | 50 wood, 50 iron    | –               | +25% iron, copper and gold |
| Deep Mining            | 100    | 100 iron, 50 copper | Improved Mining | A further +25%             |
| Advanced Manufacturing | 60     | 50 copper, 25 gold  | –               | Unlocks the tank           |
| Cavalry Training       | 40     | 50 wood, 20 gold    | –               | Unlocks cavalry            |

Bonuses add up: both mining projects give +50%. Unlocks are written on the recipe (`requiresResearch`), not repeated on the research, so the two cannot disagree. The interface works out the "Unlocks" text from the recipes.

### 3.5 Start-up checks

The server refuses to start, naming the problem, if:

- an id is used twice across resources, items, units and buildings;
- a recipe names an unknown building, asset or research, or outputs a building;
- a recipe makes units at a building that players could never move them out of or store them in;
- research has a missing or circular prerequisite, or boosts an unknown resource.

---

## 4. Jobs: manufacturing and recruitment

### 4.1 One system for both

The spec describes manufacturing (recipes) and recruitment (a cost and time on each unit) separately. They follow the same steps: pay, wait, receive the output in the building's storage. I suggest treating recruitment as a recipe made at a barracks.

This replaces the spec's `POST /api/buildings/:id/recruit` and the `recruitment_cost` and `recruitment_time` fields on units.

### 4.2 Life of a job

**Starting** is one database transaction:

1. Lock the building. Two simultaneous requests take turns.
2. If an earlier job is due but the worker has not processed it yet, finish it first.
3. Check that the building is active and idle, that the recipe is made there, and that its research is complete.
4. Post the ledger transaction: inputs × quantity, from the player to a new `manufacturing` system account.
5. Insert the job and schedule `MANUFACTURING_COMPLETE`.

**Finishing** moves the outputs from `manufacturing` into the building's own account, marks the job complete and notifies the owner. It uses the time the job was _due_, however late the worker is.

**Reading** treats a due job as finished, in the same way `statusAt` already does for construction. Collecting or moving units also finishes a due job first. If the worker's event then arrives, it finds nothing to do.

The whole batch is delivered at the end: 20 infantry take 200 minutes and arrive together. Quantity is limited to 100 per job.

Each job stores the outputs it will deliver. Editing or removing a recipe therefore never breaks jobs already running.

### 4.3 Why no queue

My notes suggested a short queue. I now recommend against one:

- A quantity covers the main need, which is keeping a building busy while the player is away.
- A queue raises questions with no good answer yet. If inputs are paid when each job starts, what happens when the player can no longer afford the next one while offline? If they are paid up front, resources are locked away and players will expect refunds.
- A queue can be added later without changing how jobs work.

---

## 5. Research

### 5.1 Progress

A project needs a number of points. Each active university adds 10 per hour from the moment it is ready, or from the start of the project if that is later:

```text
points(t) = sum over universities of  rate × (t − later of (project start, university ready))
```

For example, a 60-point project started with one university, and joined by a second after 2 hours, finishes after 4 hours: 20 points, then 40.

Everything in that formula is already stored, so progress needs **no saved counter and no periodic updates**, just like mine production. Universities produce nothing while no project is selected.

When universities can be destroyed or traded (M7, M8), the points earned so far will have to be saved at that moment. That is a small addition then, and unnecessary now.

### 5.2 Completion

Starting a project calculates when it will finish and schedules `RESEARCH_COMPLETE`. When a new university becomes active, the finish time is recalculated and an earlier event is scheduled.

The handler always checks the actual points:

- **Enough points:** mark it complete, at the calculated time.
- **Not enough**, for example because the definition was edited: schedule a new event.
- **Already complete:** do nothing. This disposes of events that were overtaken by an earlier one.

As with jobs, research that is due counts as complete before the worker processes it.

### 5.3 Production bonuses: the hardest part

Production is calculated from elapsed time at the current rate. If a mine earns 10 per hour and research raises that to 12.5, a simple change would apply 12.5 to **all** the time since the last collection. After 9 hours at the old rate and 1 at the new, the player would receive 125 iron instead of 102.

The notes proposed updating every affected mine when research completes. I now suggest something simpler: **calculate each period at its own rate.**

```text
last collected ───── 9 h at 10 ─────┬── 1 h at 12.5 ── now
                          research completed
```

The completion time is stored with the research, so the calculation can split the elapsed time there. Advantages:

- Nothing is written to mines when research completes, and no mines are locked.
- The answer is the same whether or not the worker has caught up.
- It reuses `accrueProduction`, once per period.

I tested this in a throwaway script with 200,000 random cases. The result was always within one unit of the exact value, and collecting partway through never changed the total.

**One related change.** The client estimates a mine's contents from the last collection and a single rate, which would be wrong across a change. The server will instead send the contents and time as of _now_, and the client continues from there. The client formula stays the same.

Storage grows with the rate, since capacity is 12 hours of production.

---

## 6. Storage, collection and unit transfers

### 6.1 What a building holds

Today the API reports only the resource a building produces. It will report the building's **full contents** and its **current job**. These stay private to the owner.

### 6.2 Collection

| Contents                        | Collected by hand | Collected by a capital |
| ------------------------------- | ----------------- | ---------------------- |
| Mine, lumbermill and rig output | Yes               | Yes                    |
| Factory goods (fuel)            | Yes               | Yes                    |
| Units, anywhere                 | No                | No                     |

Collection currently assumes that everything in a building can be taken, so it needs an explicit rule to exclude units. Factories have no storage limit: a job only produces what the player paid for.

### 6.3 Moving units

A player can move units from a factory to one of their own active barracks or outposts **within 6 tiles**. It is instant and free.

- **Why a limit?** Without one, tanks could be built in safety and appear instantly at a distant outpost. That would undermine army movement in Milestone 5 before it exists. With one, where you build a factory and barracks matters.
- **Why not between garrisons?** For the same reason: that should require an army.
- **What if nothing is in range?** The tanks wait in the factory until the player builds a barracks or outpost nearby.

The distance is a setting in `GAME_CONFIG`.

---

## 7. Database

One migration, `0004_research_and_jobs`. Definitions stay in code, so the spec's `research_definitions`, `production_recipes`, `unit_definitions` and `military_building_data` tables are not needed.

```text
player_research
  id, world_id, player_id
  research_id        text          definition id
  status             in_progress | completed
  started_at         timestamptz   game time
  completed_at       timestamptz   game time, null until complete
  created_at         timestamptz   real time
  UNIQUE (world_id, player_id, research_id)
  UNIQUE (world_id, player_id) WHERE status = 'in_progress'

production_jobs
  id, building_id
  recipe_id          text          definition id
  quantity           integer       > 0
  outputs            jsonb         what will be delivered in total
  status             in_progress | completed
  started_at         timestamptz   game time
  completes_at       timestamptz   game time
  created_at         timestamptz   real time
  UNIQUE (building_id) WHERE status = 'in_progress'
```

The two partial unique indexes make the database itself guarantee one project per player and one job per building.

**Additions to existing lists:**

| List             | New values                                                          |
| ---------------- | ------------------------------------------------------------------- |
| System accounts  | `manufacturing`, `research` (created automatically at start-up)     |
| Ledger types     | `JOB_STARTED`, `JOB_COMPLETED`, `RESEARCH_STARTED`, `UNIT_TRANSFER` |
| Scheduled events | `MANUFACTURING_COMPLETE`, `RESEARCH_COMPLETE`                       |

Existing worlds keep working; no reset is needed.

**Lock order:** buildings by id, then the player's research, then balances. Every command follows it, so commands cannot block each other forever.

---

## 8. API and live events

| Route                                    | Purpose                                                              |
| ---------------------------------------- | -------------------------------------------------------------------- |
| `GET /api/research`                      | Completed research, the current project and points per hour          |
| `POST /api/research/start`               | `{ researchId }`                                                     |
| `POST /api/buildings/:id/jobs`           | `{ recipeId, quantity }`                                             |
| `POST /api/buildings/:id/transfer-units` | `{ toBuildingId, units: { tank: 2 } }`                               |
| `GET /api/buildings`, `/:id`             | Now include `contents` and `job` for the owner                       |
| `POST /api/admin/assets/adjust`          | Now also accepts items. Units stay excluded, as they need a garrison |

The spec's `GET /api/research/progress` is folded into `GET /api/research`.

New refusals, all 409:

- **Jobs:** `BUILDING_BUSY`, `RECIPE_NOT_AVAILABLE`, `RESEARCH_REQUIRED`
- **Research:** `NO_UNIVERSITY`, `RESEARCH_IN_PROGRESS`, `RESEARCH_COMPLETED`, `PREREQUISITE_MISSING`
- **Units:** `NOT_A_GARRISON`, `OUT_OF_RANGE`, `UNITS_NOT_COLLECTABLE`

New live events, sent only to the owner: `player.research.changed` and `player.building.changed`. As now, they tell the client to reload; missing one does no harm.

---

## 9. Client

- **Research panel**, replacing the disabled "Research" menu entry. It shows the current project with progress, then what is available, locked (and why) and completed.
- **Tile inspector:**
  - _Factory and barracks:_ choose a recipe and quantity, see the total cost and time, and start. While busy, show progress. Locked recipes name the research they need.
  - _Factory, barracks and outpost:_ contents, with **Collect** for goods and **Move to…** for units.
  - _University:_ its points per hour and a link to the Research panel.
- **Build menu.** With eight building types the current list is too long. Show what can be built on the tile first, and fold the rest into "Not possible here" with the reasons.
- **Economy panel:** an Items section. The top bar keeps showing resources only.
- **Buildings panel:** what each building is doing, and which are idle.
- **Art:** four placeholder building sprites. The generator now skips existing files, so I will check that the building sheet is still a placeholder before regenerating it, and otherwise add frames without touching your art.

The Military menu entry stays disabled until Milestone 5.

---

## 10. Testing

**Unit tests (engine):**

- production across one or more rate changes, including full storage;
- research points and finish time as universities join;
- recipe availability and every start-up check.

**Integration tests**, each followed by the ledger audit as today:

- the full path: research, refine fuel, build a tank, move it to a barracks;
- two simultaneous job starts, and two simultaneous research starts: exactly one succeeds and only one is paid for;
- a job and a project that finish while the worker is stopped are correct before and after it catches up;
- a second university joining midway brings completion forward, and the overtaken event does nothing;
- a mine collected after research completes pays the old rate, then the new one;
- capitals collect fuel but never units;
- moving units is refused when out of range, to another player's building, or to a building that is not a garrison;
- another player sees neither contents, jobs nor research.

**Browser:** the full path with admin speed-up, plus a second player and a mobile-sized window.

---

## 11. Work plan

One commit or more per step.

| #   | Step            | Main pieces                                                                             |
| --- | --------------- | --------------------------------------------------------------------------------------- |
| 1   | Definitions     | Schemas and data for items, units, recipes and research; new buildings; start-up checks |
| 2   | Engine rules    | Production across rate changes; research progress; recipe rules. All unit-tested        |
| 3   | Jobs            | Migration; start and finish; building contents; collection rules; unit transfers        |
| 4   | Research        | Start and finish; bonuses applied to production; recipe unlocks                         |
| 5   | Client          | Research panel, job controls, build menu, other panels and sprites                      |
| 6   | Checks and docs | Browser walkthrough; spec, README and CLAUDE.md                                         |

After step 4 the whole milestone works through the API, which is a natural point to pause if you want to look before the interface is built.

---

## 12. Risks

| Risk                                                         | Mitigation                                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| **Existing production breaks**, since bonuses touch its core | With no research there is one period, which is today's calculation. The existing tests must pass unchanged |
| **Units leak into the central inventory** through collection | One rule decides what is collectable, tested for manual, collect-all and automatic collection              |
| **Players run out of resources** with more to spend on       | Costs are data. Admins can top players up. Watch for it in the playtest                                    |
| **Oil blocks tanks** for players without water nearby        | Intended scarcity, but trading only arrives in M8. If it hurts, remove fuel from the tank recipe: one line |
| **Units have no use until Milestone 5**                      | Expected. Factories, fuel and mining bonuses give this milestone its own purpose                           |
| **More to understand** for a new player                      | Locked options always say what they need                                                                   |

---

## 13. Spec changes

Written as each step is built, with rows in the edit log (section 30):

- **7.2:** the four buildings and their numbers. Also the oil rig, which its table of implemented buildings does not list yet.
- **8.3 to 8.5:** what is collectable; production across rate changes.
- **11.1, 11.2:** points without a duration; the shared job system.
- **12.1, 12.2:** units without recruitment fields; the transfer range.
- **18.5, 18.7:** the two tables, and why the definition tables are not needed.
- **19, 20.3, 20.8, 21:** new events and routes.
- **26, 30.1:** scope moved between milestones; open questions updated.
