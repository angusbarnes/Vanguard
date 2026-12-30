# Milestone 7 proposal: capitals, sieges and damage

Status: **accepted 2026-12-30, with the owner's changes below.** Where the rest of this document disagrees with them, they win.

Relevant spec sections: 7.3, 12.3 to 12.6, 14.7, 16, 18.4, 18.5, 20.3, 20.6 and 21. It also covers three items from the [long-term register](backlog.md): **G26** (staged battles), **U10** (pinned resources) and **U13** (honored graves). It settles **G21** (hiding in a garrison) and the military half of **G5** (losing a busy building).

Acceptance criterion (spec 26), extended by the owner to all buildings:

> Players can establish multiple protected regions, fight over capitals and expand into areas whose protecting capitals have been destroyed.

- [Decisions by the owner](#decisions-by-the-owner-2026-12-30)
- [1. Summary and decisions](#1-summary-and-decisions)
- [2. Scope](#2-scope)
- [3. Attacking a building](#3-attacking-a-building)
- [4. Damage and repair](#4-damage-and-repair)
- [5. Destruction](#5-destruction)
- [6. Defence bonus of capitals](#6-defence-bonus-of-capitals)
- [7. Stationing on arrival](#7-stationing-on-arrival)
- [8. Trophies for real battles only (G26)](#8-trophies-for-real-battles-only-g26)
- [9. Pins and graves on every device (U10, U13)](#9-pins-and-graves-on-every-device-u10-u13)
- [10. Locks and late workers](#10-locks-and-late-workers)
- [11. Database, API and events](#11-database-api-and-events)
- [12. Client](#12-client)
- [13. Testing](#13-testing)
- [14. Work plan](#14-work-plan)
- [15. Risks](#15-risks)
- [16. Spec and register changes](#16-spec-and-register-changes)

---

**Status: complete (2026-12-30).** The rules as built are in [spec section 16](specification.md#16-capital-protection-and-military-objectives). Where this plan differs, the spec is right.

## Decisions by the owner, 2026-12-30

All recommendations are accepted, with these changes:

1. **D7, loot.** Whoever destroys a building takes 50% of what was stored in it. Military equipment such as tanks can be captured, infantry and cavalry cannot. The rest is lost.
2. **D8, territory claims.** Milestone 9.
3. **Guarded buildings.** Housing troops becomes a capability in the building definitions, so that key infrastructure can have a defence force that comes out when the building is attacked.
4. **Defensive setting.** Barracks and outposts get a switch. While it is on, any enemy army that comes within 2 tiles is targeted, and the troops inside go after it by themselves. The radius is drawn while the building is selected.

How these fit together (my choices):

- **Only buildings with the capability send units out**: capital, university, barracks and outpost. This narrows D1, which said "any building". Tanks waiting in a factory have no crew: they do not defend it, and are what an attacker can capture.
- **Captured units join the army that struck the last blow**, because units never enter the central inventory (spec 12.2). Goods go to its owner's inventory.
- **Defenders go home.** Units that came out by themselves return to their building once no enemy is left. Section 3.3 had them stay outside, but then the building would be empty at the second attack.
- **A truce is respected.** An army that has just retreated is not targeted until its 30 minutes are over. Otherwise it could lure a garrison away without a fight.
- **Allies are left alone.** Whoever has just won a battle together with the owner is not targeted until they get a new order.
- The setting is off at first, and private.

---

## 1. Summary and decisions

An army can be ordered to attack any building of another player. It marches there, fights whoever defends it, and then wears the building down until it is destroyed or the army is driven off. A damaged building stops working until its owner pays to repair it. Destroying a capital opens its land to everyone.

A player's path through the milestone: send 10 tanks at a rival's outpost, beat the 20 infantry that come out of it, destroy it, move on to the capital behind it, and build a mine on land that was protected an hour ago.

### The questions as they were put

| #   | Question                                       | Recommendation                                                                                                                                                                                                                                                                                        |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | What do units inside an attacked building do?  | **They come out and fight**, as a new army of their owner. This ends hiding in a garrison (G21), and it means a garrison protects its building while the owner is offline. Otherwise units would sit inside untouched while the walls come down.                                                      |
| D2  | Does a damaged **capital** also stop?          | **No.** It keeps its income, collection, protection and defence bonus until it is destroyed. All other buildings stop. If one hit switched protection off, a rival could build next to a capital at once. If it stopped the income, a player with nothing left could never afford the repair.         |
| D3  | What if a player loses their only capital?     | **The next one is free**, like the first. Without it, a player who has lost everything has no income and no way back, and the spec excludes player elimination from the MVP (2.2). It applies only when no capital is left and the last was destroyed in war, so it cannot be farmed by selling (M8). |
| D4  | How long does a repair take?                   | **It is instant**, but refused while attackers are within 2 tiles. Otherwise a rich defender could cancel every hit as it lands. A repair time could be added later.                                                                                                                                  |
| D5  | How is an attack ordered?                      | **Selecting a rival's building as the destination**, just as selecting your own garrison stations the army there. The panel says "Attack Bob's Mine" before you click. The building's own panel gets an Attack button too.                                                                            |
| D6  | How does the +20% defence bonus work?          | **Damage taken is divided by 1.2**, for every unit. Raising the defence statistic by 20% sounds the same, but would only save infantry 6% of the damage and cavalry 4%. See [section 6](#6-defence-bonus-of-capitals).                                                                                |
| D7  | What happens to goods in a destroyed building? | **They are lost**, and so is a running job. Loot stays in the register (G24).                                                                                                                                                                                                                         |
| D8  | Are **territory claims** (G9) part of this?    | **Not in this milestone.** The register suggested M7 and the MVP needs them (spec 28, item 8), but they affect nothing else here. I would move them to M9. Say so if you want them now.                                                                                                               |

I have also assumed:

- Buildings do not shoot back. Only units defend.
- Passing armies never harm a building. It takes an order.
- Buildings under construction can be attacked. Building continues, and the result is damaged when it is finished.
- A repair is always complete. There is no paying for half of it.
- "Sync across player accounts" (U10, U13) means that each account's own pins and graves follow it to every device. They are not shared with other players.

---

## 2. Scope

### In scope

- Attack orders, damage, repair and destruction for every building type.
- The defence bonus of capitals.
- Health bars on the map.
- Stationing on arrival.
- G26, U10 and U13.

### Already delivered in Milestone 3

Capital construction, multiple capitals, automatic collection and restricted placement. All of them already ignore destroyed buildings, so land is freed without changes to the placement rules.

### Out of scope

| Item                                                         | Where it belongs                          |
| ------------------------------------------------------------ | ----------------------------------------- |
| Territory claims                                             | M9, if you agree with D8                  |
| Selling a busy building                                      | M8 (rest of G5)                           |
| Loot, capturing buildings, buildings that shoot, repair time | Register                                  |
| Protection for new or absent players                         | Register, new item, before strangers play |
| Demolishing your own building                                | Register, new item                        |
| Tuning any of the numbers below                              | G8                                        |

---

## 3. Attacking a building

### 3.1 An attack is an order, not a new kind of battle

The attack belongs to the **army**: "attack this building", just as an army can have a target to pursue. Battles stay what they are, armies against armies.

1. The army marches to within 1 tile of the building.
2. Any units inside the building come out as an army (D1). They are within 2 tiles, so the existing rules start a battle at once.
3. When no enemy is left, the army strikes the building every 5 game minutes, the length of a battle round.
4. A relief army that arrives starts a battle, again by the existing rules. No strikes land during a battle.
5. If the attacker wins, it carries on with the building by itself.

This is the sequence of spec 16.3, and it reuses encounters, sides, reinforcement, retreat and pursuit unchanged.

**The alternative** was to make the building a participant in a battle. That would give sieges a history and a panel. But a battle ends when one side has no armies left, which is exactly when a siege begins, so most battle rules would need exceptions. Every ruined mine would also leave a grave and a trophy.

### 3.2 Strength

```text
damage per strike = floor(sum(units × siege power) × 0.25)
```

| Army        | Per strike | Mine (100) | Outpost (150) | Barracks (200) | Capital (1000) |
| ----------- | ---------- | ---------- | ------------- | -------------- | -------------- |
| 5 infantry  | 1          | 8 h 20 min | 12 h 30 min   | 16 h 40 min    | 83 h           |
| 20 infantry | 5          | 1 h 40 min | 2 h 30 min    | 3 h 20 min     | 16 h 40 min    |
| 1 tank      | 3          | 2 h 50 min | 4 h 10 min    | 5 h 35 min     | 28 h           |
| 10 tanks    | 30         | 20 min     | 25 min        | 35 min         | 2 h 50 min     |

Times are game hours without resistance. The health values are the ones already in the definitions.

Rounding down is deliberate. Fewer than 4 infantry do no damage at all, so nobody can shut down an economy with single soldiers. Splitting an army never adds damage either. An attack by an army that is too weak is refused, and one that becomes too weak gives up.

### 3.3 Rules

- **Coming out:** units inside _any_ building defend it, not only those in garrisons. Otherwise tanks waiting in a factory would be the new way to hide. This is checked before every strike, so units that arrive during a siege come out as well.
- The new army stays outside if it wins. It may exceed the limit of 20 armies, because it was not the player's choice.
- **Attacking ends a truce.** An army has 30 minutes of safety after a retreat, and must not spend them besieging someone.
- **Two rivals attacking the same building** meet and fight each other first. That is how armies of different players already behave.
- **An order aimed at a building survives a battle that the army wins.** This applies to attacks and to stationing (section 7). Other orders end in a battle, as now.
  - Exception: if the owner of the building was an ally in that battle, the attack is dropped.
- **Calling it off:** move the army, or press Stop. Stop is currently refused for a standing army and must accept a besieging one.
- An attack order is private until the army arrives, like an order to join a battle. The owner is notified when the siege begins and when the building falls, not at every strike.

---

## 4. Damage and repair

### 4.1 When a damaged building stops

A building is damaged from the first strike until it is fully repaired. `buildings.damaged_at` records the moment. Everything it does over time counts up to that moment and no further:

| Building              | While damaged                                                             |
| --------------------- | ------------------------------------------------------------------------- |
| Mine, lumbermill, rig | Produces nothing. What it had produced can still be collected             |
| Factory, barracks     | The running job pauses and continues after the repair. No new jobs        |
| University            | Contributes no research points. If no other one works, the project pauses |
| Barracks, outpost     | Units can still go in and out, so that it can be defended                 |
| Capital               | Carries on (D2)                                                           |

One function answers "until when has this building worked?" (`min(now, damagedAt)`), and production, jobs and research all use it. Nothing is written per building while time passes, as before.

### 4.2 Repair

```text
cost of each resource = ceil(construction cost × missing health / full health × 0.80)
```

| Example               | Cost                                  |
| --------------------- | ------------------------------------- |
| Mine, 50% damaged     | 24 wood, 8 iron                       |
| Barracks, 25% damaged | 24 wood, 8 iron                       |
| Capital, 50% damaged  | 120 wood, 60 iron, 20 copper, 10 gold |

Buildings that were free to found cost the same to repair as any other. The 80% is a setting.

A repair is one database transaction, with one ledger posting of the new type `REPAIR`:

1. Take the payment (player → `construction`).
2. Write down what the building had produced up to the damage (`production` → building).
3. Restore the health, and restart production from now. The fraction of a unit in progress is kept.
4. Move the end of a paused job by the length of the pause, and schedule its completion again.

Step 2 is needed because the pause would otherwise be counted as production time, or production from before it would be lost.

### 4.3 Research points

Progress is calculated from the start of the project and the time each university became active. That only works while universities never stop. The Milestone 4 plan (5.1) foresaw this: **the points have to be saved when a university is lost.**

`player_research` gets `banked_progress` and `counted_from`. Whenever a university is damaged, repaired or destroyed:

1. Finish the project if it was due by then.
2. Add the progress so far to the bank, including fractions of a point, and count from this moment.
3. Schedule the completion again, or none if no university is working.

The formula itself stays the same, with less to go and a later start. Milestone 8 can call the same function when a university is sold.

---

## 5. Destruction

At zero health, in one database transaction:

- The building becomes `destroyed`, with `destroyed_at` and `destroyed_by_player_id`. The row is never deleted: it is the permanent record the spec asks for.
- The building asset and its contents move to the `battle` system account, in a posting of the new type `BUILDING_DESTROYED`. The asset instance is marked `destroyed`, a status that already exists.
- A running job is marked `lost`. Its inputs were paid when it started and are gone.
- Armies on their way to attack it or be stationed there finish their walk, and their order ends.
- Everybody's map removes it. Its tile and deposit are free at once.

If it was a capital, its protection, collection, income and defence bonus end at that moment, because all of them already depend on it being active.

**The free capital (D3).** `freeFirst` is decided by looking for an earlier founding in the ledger. For capitals the rule becomes: free if the player has no standing capital **and** has founded no more for free than they have lost in war. Each one lost earns at most one.

---

## 6. Defence bonus of capitals

An army within the radius (6 tiles) of an active capital of its own player takes less damage:

```text
damage taken = share × defenceScale / (defenceScale + defence) / 1.20
```

- The spec asks for "+20% effective defence". Applied to the defence statistic, the effect depends on the unit and is hardly noticeable: 6% less damage for infantry, 4% for cavalry, 13% for tanks. Dividing the damage gives everyone 17% less, as if they had 20% more health.
- 20 defenders then fight about as well as 22 (their strength rises by the square root of 1.2, or 9.5%). The luck calculation uses the same strength, so it stays consistent.
- The position of each army counts, at the moment of the round. Allies of the owner get no bonus. Several capitals do not add up.
- The percentage goes into the capital's definition (`effects.defenceBonusPercent`).
- The battle panel marks the armies that have it.

---

## 7. Stationing on arrival

Selecting the tile of one of your own barracks or outposts as the destination, by Move or right-click, now means "go inside". The panel says "Station in Outpost (25, 5)" while you aim. To stand beside the building, choose any other tile.

- **The units go inside at the exact moment of arrival**, in the military simulation, whether or not anyone is online. The army is disbanded, as it is when stationed by hand.
- The client sends the player's intention (`station`, with the building's id). The server does not guess it from the coordinates, so a plain move to the same spot still only moves.
- An army that already stands there goes in at once.
- **In a battle** this is a retreat into the garrison. The building must be more than 2 tiles from the battle, as for any retreat. After a won battle on the way, the army walks on.
- If the building is gone, sold or unfinished on arrival, the army waits outside.
- The owner gets one message, "Army 3 is stationed in Outpost (25, 5)", instead of the usual one about its arrival.
- Stationing by hand stays, for moving only part of an army inside.

This covers the part of register item G19 about entering a garrison. Journeys with several stops and patrols remain.

---

## 8. Trophies for real battles only (G26)

A trophy is awarded only if **each side had at least 5 units in the battle at one time**. The number is a setting (`battle.trophyMinimumForce`).

You were right that the data exists. No new column is needed, but the obvious calculation is wrong:

- **Not usable:** adding up what every army brought in (`initial_units`). Five soldiers who arrive one after another, each after the last one has died, would count as 5.
- **Usable:** `battle_rounds`. Each round stores the units left on both sides and the losses of every army. Together they are the units that stood in that round:

```text
force of a side in a round = units left after it + units lost in it
largest force = the maximum over all rounds
```

I checked this against the six battles in `exports/trophies-2026-12-30.json`. In five of them both calculations agree. In "Battle of the Frozen Hedgerow", which was reinforced, the sums are 30 and 25, but no more than 22 and 20 units ever stood there at once.

What follows from the rule:

- Reinforcements count as soon as they have been there for a round.
- The two sides need not reach 5 in the same round. A side that is worn down before the other one grows still counts.
- Allies on one side count together.
- A battle that ends before its first round, because someone walks away, gives no trophy.
- The victor is told why there is none. Graves and battle records are unaffected.
- All six exported trophies (T15) meet the new minimum.

The calculation is a pure function in the engine, used where trophies are awarded. The last round is already stored by then.

---

## 9. Pins and graves on every device (U10, U13)

**Pinned resources** go into `player_settings.preferences`, which exists and is unused. The server checks that they are at most three known resources or goods. The last change wins.

**Honored graves** get a small table, `honored_graves` (player, battle, time), instead of a list in `preferences`:

- Honoring is adding one row, so two devices cannot overwrite each other's lists.
- There is no need to cap the list, which stops at 500 in the browser today.
- "Honor the fallen" is meant to do more one day (G25), and this gives it a record to build on.

`GET /api/battles` is already specific to the player, so every battle simply gains `honored: true` or `false`. Other open devices of the same player are updated live in both cases.

What browsers have saved so far is not carried over: pins return to wood, iron and copper, and at most 50 old graves reappear once.

---

## 10. Locks and late workers

Until now, armies could not affect buildings. Now an overdue strike could change what a collection, a job or a repair should do.

- **Building commands take the world lock first**, as construction and all army commands do: collecting, jobs, unit transfers, naming, repair and starting research. The worker's handlers for construction, jobs, research and collection do the same. If a military update is overdue, it runs before the command.
- This also rules out deadlocks. A siege touches buildings of several players, in a different order than "collect everything" does.
- The price is that these commands now take turns within a world. That is fine for 16 players, and already in the register (T8).
- **The worker advances the simulation to the time of the event it is processing**, not to the present. After a long pause, strikes, hourly collections and finished jobs then happen in their proper order. At start-up the server only sets the alarm, instead of running ahead.

---

## 11. Database, API and events

### 11.1 Migration `0009`

| Table             | Change                                                                         |
| ----------------- | ------------------------------------------------------------------------------ |
| `buildings`       | `damaged_at`, `destroyed_at`, `destroyed_by_player_id`. `health` exists        |
| `armies`          | `target_building_id`, `target_order` (`station` or `attack`), `next_strike_at` |
| `player_research` | `banked_progress`, `counted_from` (filled with `started_at`)                   |
| `production_jobs` | Status `lost`                                                                  |
| `honored_graves`  | New                                                                            |

The order is stored and not derived from who owns the building. If a building is sold while an army walks to it (M8), a move to one's own garrison must not turn into an attack.

`pnpm ledger:verify` also checks that a destroyed building is empty and belongs to nobody, and that health and `damaged_at` agree.

### 11.2 Endpoints

| Endpoint                         | Body                  | Purpose                                    |
| -------------------------------- | --------------------- | ------------------------------------------ |
| `POST /api/armies/:id/attack`    | `{ buildingId }`      | March to a rival's building and besiege it |
| `POST /api/armies/:id/station`   | `{ buildingId }`      | March to an own garrison and go inside     |
| `POST /api/buildings/:id/repair` | –                     | Pay and restore                            |
| `POST /api/battles/:id/honor`    | –                     | Clear a grave from one's own map           |
| `GET`, `PUT /api/preferences`    | `{ pinnedResources }` | Pins                                       |

- Every building gains `health` and `damagedAt`, visible to everyone. Armies gain `target`, visible to their owner. Battles gain `honored`. Research gains the banked progress.
- New refusals: `OWN_BUILDING`, `ARMY_TOO_WEAK`, `NOT_DAMAGED`, `UNDER_SIEGE` and `BUILDING_DAMAGED`.
- `POST /api/buildings/:id/destroy` from spec 20.3 is not needed for sieges. An administrator's version belongs to M9.

### 11.3 Live events

`world.building.changed` for damage and repair (exists), `world.building.removed` (new), `player.preferences.changed` and `player.grave.honored` (new, private).

### 11.4 Settings

`GAME_CONFIG.siege`: `range` 1, `strikeMinutes` 5, `damageRate` 0.25. Also `repairCostPercent` 80 and `battle.trophyMinimumForce` 5.

---

## 12. Client

- **Health bars:** `WorldScene.drawProgress` draws the construction bar. Its drawing code becomes a small shared function, used for both. A damaged building shows its health in green, amber or red at the bottom of its tile. If it is also under construction, the two bars are stacked. Everyone sees them. `MapBuilding` gains `health` from 0 to 1.
- **Choosing a destination:** the map already aims at the centre of a tile that has a building. The React side looks up the building there and sends `station`, `attack` or `move`. The map code does not change for this.
- **Army panel:** what the click will do while aiming, including the estimated duration of an attack; status texts for stationing and besieging; Stop during a siege.
- **Building panel:** health; Repair with its cost, or why it is refused; for a rival's building, Attack with a choice of army, like Pursue.
- **Damaged buildings elsewhere:** marked in the Buildings tab. The "storage full" mark, estimates, job progress and research progress all stop at the moment of damage.
- **Pins and graves:** the two hooks use the server instead of `localStorage`.

---

## 13. Testing

**Engine:** damage and rounding; repair cost; approaching a building; strikes at exact times; units coming out; orders after a won battle; stationing, also during a truce and as a retreat; the defence bonus at the edge of the radius and with overlapping capitals; banked research through several interruptions; largest force with trickled reinforcements, a returning army and no rounds.

**Server, with a ledger audit after every test:**

- A whole siege: outpost with a garrison, then the capital, then the attacker builds on the freed land.
- The same result with a punctual and a late worker, including collections and jobs along the way.
- Mine, factory and university: damaged, repaired, and the totals exactly right.
- Repair refused during a siege; two repairs at once are paid for once.
- Losing the only capital gives one free one, and not a second.
- Simultaneous collecting, repairing, attacking and stationing without deadlocks.
- 4 against 40 gives no trophy; 4 reinforced to 5 does; five arriving one by one do not.
- Pins and graves in two sessions of one player, and not visible to another.

**Browser:** two players, one siege from start to finish, health bars at several zoom levels, stationing by click and right-click, and pins on a second device.

---

## 14. Work plan

One commit or more per step, with type check and tests each time.

1. **Independent items:** G26, U10 and U13.
2. **Locks:** world lock for building commands, worker in step with events. No change in behaviour.
3. **Damage and repair:** migration, pausing of production and jobs, banked research, repair, audit. Tested by damaging buildings directly in the database.
4. **Engine:** orders aimed at buildings, stationing, sieges, units coming out, defence bonus.
5. **Server:** the two orders, ledger postings, destruction, free capital, notifications.
6. **Client:** health bars, orders, panels.
7. **Browser check, spec, developer guide, register and status.**

Steps 1 and 2 are useful by themselves, whatever you decide above.

---

## 15. Risks

| Risk                                                                                                        | Answer                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Interrupted time** is the most error-prone part: production, jobs and research must neither lose nor gain | One function decides until when a building worked. Tests compare totals with values worked out by hand                                |
| The simulation now creates armies and touches the contents of buildings                                     | It stays pure and reports what happened. `record` in `battles/military.ts` writes it, in the order it happened, as it does for losses |
| Commands sent while the worker is far behind run ahead of overdue collections                               | Goods in a building destroyed in that gap can be lost. Only after an outage, and accepted for the MVP                                 |
| Strong players can crush new ones from the first minute                                                     | A new register item, to be settled before strangers play. D3 gives a way back                                                         |
| Sieges may be too fast or too slow                                                                          | Four settings. Not tuned now, as agreed                                                                                               |

---

## 16. Spec and register changes

**Spec**

- 2.2 and 7.3 say that only capitals can be destroyed. Both change.
- 16 gets the rules above. Also 6.5, 7.2, 8.5, 8.6, 11.1, 11.2, 12.3 to 12.6, 14.3, 14.7, 17, 18, 20, 21 and 26.
- 30.1: "Hiding in a garrison" is settled. "Territory claims" is settled according to D8.
- `CAPITAL_SIEGE_RESOLUTION` (18.9) is not needed; `MILITARY_UPDATE` covers it.

**Register**

- Remove G21, G26, U10 and U13.
- G5: only selling is left (M8). G9: according to D8. G19: entering a garrison is done. T8: more commands now take turns.
- New: protection for new and absent players; buildings that defend themselves; repair that takes time; demolishing one's own buildings.
