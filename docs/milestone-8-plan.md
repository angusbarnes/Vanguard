# Milestone 8 plan: trading, battle depth, farming and housing

Status: **approved in advance (2026-12-31).** The owner asked for the plan and its execution in one go and left the judgments to the author. Every judgment is listed below, so that it can be changed afterwards. All numbers are starting values and live in the definitions.

Relevant spec sections: 2, 7, 8, 9, 10, 11, 12, 13 to 16, 18, 20, 21 and 26. It also covers the [battle depth proposal](battle-depth-plan.md) in full, and these items from the [register](backlog.md): **G5** (selling a busy building), **G22** (battle depth), **G32** (Defensive Engineering) and **G34** (more builders).

Acceptance criteria:

> Players can securely trade resources, military assets and buildings without losing assets through concurrent or duplicated transactions. (spec 26)
>
> Which units an army has, where it stands and how it is supplied decide a battle, not only how many there are.
>
> A player who keeps their people fed earns more builders.

## 1. Decisions

| #   | Question                                      | Decision                                                                                                                                    | Why                                                                                  |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| D1  | Order of work                                 | Farming first, then battles, then trading.                                                                                                  | Trading moves every kind of asset, so it comes after all kinds exist.                |
| D2  | How food reaches houses                       | Once a game hour, houses eat from the central inventory, and what is missing straight from the owner's farm stores.                         | Food must be constant, but a player who grows enough must not starve by logging off. |
| D3  | "Farms are needed to make housing"            | Houses can only be built by a player with a finished farm, and live on food.                                                                | Both readings hold.                                                                  |
| D4  | "A builders' hut per 100 people"              | Each hut needs 100 housed people of its own. A hut without them stands idle.                                                                | Losing people costs the extra builder, and gives it back when they return.           |
| D5  | Owner's questions in the battle proposal (§9) | Built within this milestone, with supply, with the roster as proposed.                                                                      | The request.                                                                         |
| D6  | Trading units                                 | Goods move at once; **units march** from the seller's building to the buyer's garrison as an ordinary army.                                 | Otherwise two friendly players could teleport armies by selling them back and forth. |
| D7  | Who sees an offer                             | Each offer is addressed to one player.                                                                                                      | Spec 10.3: no public order book, no anonymous trading.                               |
| D8  | Selling a busy building (G5)                  | It moves as it is: contents, people and a running batch go with it. A continuous recipe stops. Not while being built, repaired or attacked. | Spec 10.4, and a new owner should not pay for a recipe they did not choose.          |
| D9  | Trophies                                      | Can be offered, not asked for.                                                                                                              | Nobody can see which trophies another player has.                                    |
| D10 | Bombardment destroying a building             | Nothing is looted or captured.                                                                                                              | Nobody is there to take it.                                                          |

**Added while building:** the column gets safe conduct from the other party of the trade (spec 10.5), because the two columns of an exchange of units would otherwise fight on the road.

## 2. Farming, housing and builders

### 2.1 Food

A new resource, `food`. It has no deposits.

| Building      | Terrain          | Cost                          | Time   | Effect                            |
| ------------- | ---------------- | ----------------------------- | ------ | --------------------------------- |
| Farm          | grassland, hills | 40 wood, 10 iron (first free) | 1 h    | 20 food per hour, stores 12 hours |
| Houses        | general          | 60 wood, 10 iron              | 30 min | room for 50 people; needs a farm  |
| Builders' Hut | general          | 80 wood, 20 iron              | 30 min | 1 more builder; needs 100 people  |

A farm is an ordinary production building. It is collected like a mine.

### 2.2 People

Each house holds its own number of people, and changes once per game hour:

```text
target = people + 10, at most 50 (a damaged house does not grow)
food needed = ceil(target / 10)
if it gets all of it:   people = target
else:                   people = max(food × 10, people − 10)
```

So a house fills in five hours, and a starving one empties in five. Houses eat in the order in which they were built. The food is taken in this order: central inventory, then the stores of the owner's farms. It leaves through the ledger (`CONSUMPTION`, to a new `consumption` system account).

The hourly event for automatic collection does this too, after collecting. It already runs once per game hour, in order, however late the worker is.

People belong to the building: they are lost when it is destroyed, and go with it when it is sold.

### 2.3 Builders

```text
builders = 5 + min(working huts, floor(people / 100))
```

A hut can only be ordered while `huts standing or ordered < floor(people / 100)`. When the number changes, waiting projects are replanned as before.

### 2.4 Requirements

Building definitions get three optional requirements, checked by one engine function that the server enforces and the build menu shows: research completed, a finished building of some type, and enough people.

## 3. Battles

The [battle depth proposal](battle-depth-plan.md) is built as written. This section only records how its open points are settled.

### 3.1 Units and combat

The nine units of the proposal, with its values. A unit is `soft` or `armoured`, stands in the `front` or `rear`, and may be a flanker, aim at armour, or gain from being dug in.

Each type of unit of each army spreads its fire over the enemy's (army, unit type) pairs in proportion to `number × health`, rear pairs weighted by `1 − 0.8 × screen`. Its attack against the _target's_ kind decides the damage. Terrain, cover, dug in, stance and capital protection then reduce or raise what each target takes, never below half. Defence applies last.

### 3.2 Points the proposal leaves open

| Question                                             | Decision                                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Whose terrain counts                                 | The tile each army stands on: it protects who is there, and hampers armour that is there.                   |
| What Assault halves                                  | The damage reduction of dug-in targets, not the attack bonus of dug-in machine guns.                        |
| When an army is dug in                               | It had stood still for an hour when it entered the battle. Moving ends it.                                  |
| "Halved if the retreating side has as many flankers" | Halved when the enemy has flankers and the retreating army has at least as many. Hold doubles afterwards.   |
| Wounds                                               | Kept with the army, healing evenly over 6 game hours. Units that leave an army leave unhurt.                |
| What "manned" means for a bunker                     | Units inside, or an army of its owner within its cover. A garrison that comes out to fight keeps it firing. |
| Who the towers shoot                                 | The nearest army that a garrison would come out against.                                                    |
| Bombarding an army or building that is out of range  | The army first marches to its range. It does not follow a target that leaves.                               |
| Who fires back                                       | A standing army with guns in range fires one volley back.                                                   |
| Bombardment and battle                               | An army that is drawn into a battle stops bombarding.                                                       |

### 3.3 Supplies

An army's account holds ammunition, shells and fuel. It loads from its owner's central inventory, up to 24 rounds' worth, when it is within 1 tile of one of their garrisons or within the radius of their capital: after every command or event, and before each round and volley. The simulation does this itself, so that it comes out the same however late it runs.

Units moved between armies take supplies in proportion. A disbanded army returns them. Half of what a destroyed army carried goes to the largest enemy army in the battle.

Running short is gradual: ammunition scales damage from 40% to 100%, fuel from 50% to 100% for vehicles (half speed when empty), and only the part of the guns that has shells fires.

### 3.4 Engine

The rules stay in `packages/game-engine`. `combat.ts` takes each army's situation (terrain, dug in, stance, cover, protection, supply) as plain data, so that tests and `pnpm battle:sim` need no world. The simulation gets the terrain as a lookup, the players' stores of supplies and the buildings' guns as state.

## 4. Trading

### 4.1 Bank

| Building | Terrain | Cost                                  | Time |
| -------- | ------- | ------------------------------------- | ---- |
| Bank     | general | 100 wood, 60 iron, 30 copper, 10 gold | 2 h  |

Operational means finished and undamaged. The seller needs one to make an offer, and both need one when it is accepted.

### 4.2 An offer

The seller names one player, what they offer, what they ask, and for how long (1 to 168 game hours, 24 by default). At most 20 open offers per player.

| Kind                | Offered from             | Asked for               | On acceptance                           |
| ------------------- | ------------------------ | ----------------------- | --------------------------------------- |
| Resources and items | central inventory        | yes                     | central inventory                       |
| Units               | a building of the seller | yes, by type and number | march to the receiver's chosen garrison |
| Building            | a finished building      | yes, a particular one   | changes owner where it stands           |
| Trophy              | the seller's trophies    | no                      | changes owner                           |

### 4.3 Escrow and execution

What is offered moves into an `ESCROW` account when the offer is made, so it cannot be spent twice. Nothing of the buyer's moves until they accept. Then everything moves in one database transaction, under the world lock, in one ledger transaction. Cancelled, declined, expired and void offers return the escrow where it came from.

A building in escrow still works for the seller. Its instance is held by the escrow account, and the ledger verifier allows exactly that.

An offer becomes **void** when something it depends on goes away: a building it offers or asks for, or a building its units came from, is destroyed. The escrow is returned first, so listing something protects nothing. A building cannot be offered or given while units from it are in escrow.

### 4.4 Changing a building's owner

Before: finish its due jobs, write down what it has produced, pay capital income to the old owner, save both players' research progress. After: new owner, defensive setting and continuous recipe off, builders of both replanned.

## 5. Database, API and events

Migrations, additive apart from one column:

1. `buildings.population`.
2. Armies: `stance`, `wounds`, `wounded_at`, the bombardment order. Buildings: `next_fire_at`. Battle participants: `dug_in`; `wounds` moves to the army. Rounds: `modifiers`.
3. `trade_offers` and `trade_offer_lines`. The offer carries its escrow account, so spec 18.8's separate escrow table is not needed.

| Route                                                | Purpose                                      |
| ---------------------------------------------------- | -------------------------------------------- |
| `POST /api/armies/:id/stance`                        | Assault, standard or hold                    |
| `POST /api/armies/:id/bombard`                       | Bombard a building, army or side of a battle |
| `GET /api/players`                                   | Whom to trade with                           |
| `GET /api/trades`, `POST /api/trades`                | Own offers, in and out; make one             |
| `POST /api/trades/:id/accept`, `/cancel`, `/decline` | Answer one                                   |

New event: `player.trade.changed`.

What is private stays private: people, supplies, and the supply state in battle reports are sent to their owner only.

## 6. Client

- Build menu: requirements. Houses: people and food. Builder status: how many come from huts.
- Army panel: stance, supplies, wounds, and a bombard order. Battle panel: the modifiers of the last round, and bombarding a side.
- Research panel: the new effects.
- A **Trade** section: incoming offers, own offers, a new offer, and past ones.
- Placeholder art for everything new. The generator learns to _add_ missing frames to existing sheets, so that the owner's art is never repainted.

## 7. Testing

- Engine: people and food; the counters of the proposal (infantry, cavalry, screened artillery; dug-in guns); flankers, retreat, healing; terrain, cover, stances; supplies; towers; bombardment.
- Integration: feeding and huts; supplies through the ledger; stance and bombardment routes; each kind of trade, cancel, expiry, voiding, no bank, two acceptances of one offer. The ledger verifier runs after each.
- In the browser, on a separate database.

## 8. Work plan

Each step is committed on its own on the branch `milestone-8`, then the branch is merged into `main`.

1. This plan.
2. Food, farms, houses and builders' huts.
3. Combat: kinds, lines, flankers, retreat and wounds; `pnpm battle:sim`.
4. Units, items, recipes and research.
5. Terrain, dug in, cover, stances and battle reports.
6. Fortified buildings, watchtower and bunker.
7. Bombardment.
8. Supplies.
9. Client for battles.
10. Trading: server, then client.
11. Spec, register and guides.

## 9. Effects on a game in progress

- Run `pnpm db:migrate`. Nothing is reset.
- Tanks now need the research Armoured Warfare. Tanks that exist are kept.
- Armies fight at 40% until they have ammunition, which a factory makes.
- Siege power of tanks falls from 12 to 8.
