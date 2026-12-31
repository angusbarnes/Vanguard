# Battle depth: proposal

Status: built with Milestone 8 (2026-12-31). The spec (14.3 to 14.12, 16.8) describes what the game does now; this is kept for the reasoning. All numbers are starting values.

**About the examples.** Battle results were calculated with a throwaway script that uses average luck. In the game, luck (spec 14.3) still swings close fights. "Resources" means all raw inputs added together, so 1 gold counts the same as 1 wood. It is a rough measure for comparing armies of equal price.

**Contents:** 1 Today · 2 Combat model · 3 Units and items · 4 Research · 5 Buildings and ranged combat · 6 Supply · 7 Phases · 8 Left out · 9 Questions

## 1. How battles work now, and what is missing

Every 5 game minutes a round is fought. Both sides strike at once:

1. Each side adds up `units * attack` and takes 10% of it as damage.
2. The damage is shared over the enemy's unit types by how much health each type has.
3. Each share is reduced by `10 / (10 + defence)`.
4. Every full unit's worth of health costs one unit. The remainder stays as wounds.

**Example: one round of 40 infantry against 20 infantry.** The 40 deal `40 * 4 * 0.1 = 16` damage. Infantry have defence 5, so `16 * 10/15 = 10.7` gets through. Infantry have 10 health, so the smaller side loses 1 soldier and carries 0.7 damage into the next round.

| Per unit | Infantry | Cavalry | Tank |
|---|---|---|---|
| Resources to make | 25 | 50 | 170 |
| Effective health (health and defence) | 15 | 15.6 | 210 |
| Strength, `sqrt(attack * effective health)`, per resource | 0.31 | 0.19 | 0.47 |

What is missing:

- **Cavalry is a worse infantry.** It costs twice as much and is weaker. *Example:* 20 cavalry and 40 infantry both cost 1,000. The infantry win and keep 31 of 40.
- **Tanks win per resource**, infantry per hour of building time. There is no other trade-off.
- **Composition does not matter.** No unit counters another and nothing protects anything. A player never needs to ask what the enemy has, only how much.
- **Nothing distinguishes attacking from defending.** `defence` is just armour. Waiting for an enemy, terrain and buildings (apart from the capital) give nothing.
- **No decisions after contact**, except retreating.
- **War has no running cost.** Fuel is only a tank ingredient.
- **Wounds vanish on leaving a battle**, so retreating and returning heals.

## 2. Combat model

The round stays as above, with three additions: what a unit is good against, who gets hit, and the situation. It stays deterministic apart from the seeded luck, stays in `resolveRound`, and stays data-driven.

### 2.1 Soft and armoured targets

**Why:** so that some units counter others.

Each unit is either `soft` or `armoured`, and has two attack values, one against each. When a side strikes, each attacking unit uses the value that matches the type it is hitting.

*Example:* a tank (24 soft, 30 armoured) does much the same to anything. An anti-tank gunner (2 soft, 20 armoured) is ten times better against a tank than against infantry.

**Anti-tank guns aim at armour first.** If damage were only shared by health, a few tanks hidden among many infantry would hardly be shot at. *Example:* 20 anti-tank gunners against 60 infantry and 2 tanks would do 1.9 damage a round to the tanks. With this rule they do 11.4, so a tank (60 health) falls about every half hour. While there is armour in front of them, they ignore the infantry.

Luck (spec 14.3) compares the strength of the two sides. It would use each side's attack against the units it actually faces, so anti-tank guns count as weak against infantry.

### 2.2 Front, rear and flankers

**Why:** so that fragile, powerful units need protecting, and fast units have a job.

Artillery stands in the **rear**. Everything else is **front**. The front screens the rear:

```text
screen      = min(1, front health / (2 * rear health))
rear weight = 1 - 0.8 * screen          (damage the rear avoids goes to the front)
```

With front health at least twice the rear's, the rear takes only a fifth of its normal share. With no front at all, it takes everything.

**Flankers** (cavalry, armoured cars) get round the screen: half of their attack goes straight at the rear units. Against an army without a rear they fight like anyone else.

*Example: one round against 20 infantry (200 health) and 5 field artillery (75 health).* The screen is full, so the artillery gets 7% of normal fire instead of 27%.

| Attacker (1,000 resources each) | Damage to the infantry | Damage to the artillery |
|---|---|---|
| 40 infantry | 9.9 | 1.0 |
| 25 cavalry | 6.2 | 9.7 |

The whole battle, for the same three armies:

| Attacker | Defender | Result |
|---|---|---|
| 40 infantry | 20 infantry, 5 artillery | Defender wins, keeping 43% of its value |
| 25 cavalry | 20 infantry, 5 artillery | **Cavalry wins**, keeping 40% |
| 25 cavalry | 40 infantry | Infantry win, keeping 43% |

So screened artillery beats infantry, cavalry beats screened artillery, and infantry beats cavalry.

### 2.3 Situation modifiers

**Why:** so that where and how you fight matters, and a defender has an advantage.

| Modifier | Effect | Condition |
|---|---|---|
| Terrain | Forest: soft units take 25% less, armoured units deal 25% less. Hills: 20% less taken. Mountains: 35% less taken, armoured units deal 40% less. | Tile where the battle is |
| Dug in | 25% less taken. Machine guns and anti-tank guns also deal 50% more. | Stood still for 1 game hour before contact |
| Cover | Barracks and outpost 15% less taken, bunker 40% | Own units within 1 tile of the building |
| Capital | Damage divided by 1.2 (unchanged) | Within 6 tiles |

**They multiply, and damage taken never falls below half.** *Example:* dug in (0.75), in hills (0.8), near the capital (0.83) gives `0.75 * 0.8 * 0.83 = 0.50`. Adding barracks cover changes nothing, because the floor is reached.

**Example: what digging in is worth.** Both pairs cost about 1,700.

| Fight | Defender in the open | Defender dug in |
|---|---|---|
| 68 infantry attack 31 machine gunners | Infantry win, keeping 50% | **Gunners win**, keeping 55% |
| 10 tanks attack 31 anti-tank gunners | Tanks win, keeping 7 of 10 | **Gunners win**, keeping 26% |

Guns are therefore weak in a meeting fight and strong when they are placed in advance. The answers to them: against machine guns, tanks (10 tanks beat 31 dug-in machine gunners without losses); against anti-tank guns, infantry; against either, artillery.

### 2.4 Stances

**Why:** a decision that still works for a player who is offline.

One setting per army, chosen in advance. It can be changed during a battle and applies from the next round.

| Stance | Dealt | Taken | Other |
|---|---|---|---|
| Assault | +25% | +25% | Halves the enemy's dug-in bonus |
| Standard | – | – | – |
| Hold | -25% | -25% | Retreat losses doubled |

*Examples:* use Assault to dig out an enemy (their 25% protection becomes 12.5%). Use Hold when waiting for reinforcements, knowing that getting away will cost more.

### 2.5 Retreat, pursuit and wounds

**Why:** so that fast units matter at the end of a battle, and retreating no longer heals.

Retreat losses are 5% as today, with two changes:

- **+5%** if the enemy has at least 1 flanker for every 5 retreating units.
- **Halved** if the enemy has flankers and the retreating side has at least as many.

*Example:* 40 infantry leave a battle. Against infantry only they lose 2. Against an enemy with 8 cavalry they lose 4. If they have 8 cavalry of their own as a rear guard, the loss is back to 2.

**Wounds stay with the army** and heal steadily over 6 game hours. *Example:* an army that leaves with 8 damage on its infantry still has 4 after 3 hours.

### 2.6 Battle report

Each round records the modifiers that applied, and the battle panel lists them ("Dug in", "Forest", "Artillery screened"). Without this, players cannot learn why they lost. Enemy composition stays private.

## 3. Units, equipment and items

| Unit | Class / line | Attack soft / armoured | Health | Defence | Mobility | Siege | Special | Role |
|---|---|---|---|---|---|---|---|---|
| Infantry | soft, front | 4 / 1 | 10 | 5 | 1.0 | 1 | | Cheap screen |
| Cavalry | soft, front | 8 / 1 | 12 | 3 | 1.8 | 0.5 | Flanker | Raid guns, pursue |
| Machine gunners | soft, front | 14 / 0 | 10 | 5 | 0.8 | 0 | Dug-in bonus | Stop infantry |
| Anti-tank gunners | soft, front | 2 / 20 | 10 | 5 | 0.8 | 2 | Aims at armour; dug-in bonus | Stop tanks |
| Engineers | soft, front | 2 / 2 | 10 | 4 | 1.0 | 6 | | Cheap siege |
| Armoured car | armoured, front | 14 / 4 | 30 | 10 | 2.0 | 2 | Flanker | Fast raider |
| Tank | armoured, front | 24 / 30 | 60 | 25 | 0.7 | 8 | | Breakthrough |
| Field artillery | soft, rear | 30 / 8 | 15 | 1 | 0.6 | 10 | Range 4 | Ranged support |
| Siege howitzer | soft, rear | 6 / 4 | 20 | 1 | 0.4 | 30 | Range 5 | Destroys buildings |

Against today: cavalry gets cheaper (50 to 40) and hits harder, and the tank's siege power falls from 12 to 8 so that artillery and engineers are the siege specialists.

### 3.1 Recipes

Soldiers are trained at a barracks. Vehicles and guns are built at a factory and then moved to a garrison, as tanks are today. Build times are still to be chosen.

| Unit | Inputs | Resources |
|---|---|---|
| Infantry | 15 iron, 10 wood | 25 |
| Cavalry | 20 iron, 15 wood, 5 gold | 40 |
| Machine gunners | 15 iron, 10 wood, 2 firearms | 55 |
| Anti-tank gunners | 15 iron, 10 wood, 2 firearms | 55 |
| Engineers | 15 iron, 20 wood, 5 explosives | 40 |
| Armoured car | 40 iron, 20 copper, 10 fuel, 1 engine | 110 |
| Tank | 50 iron, 10 copper, 20 gold, 10 fuel, 2 engines | 170 |
| Field artillery | 60 iron, 25 wood, 15 copper | 100 |
| Siege howitzer | 130 iron, 30 wood, 40 copper | 200 |

### 3.2 New items

| Item | Made at | From | Used for |
|---|---|---|---|
| Firearms | Factory | 10 iron, 5 wood | Machine gunners, anti-tank gunners |
| Engines | Factory | 30 iron, 10 copper | Armoured car, tank |
| Explosives | Refinery | crude oil, copper | Shells, engineers |
| Ammunition | Factory | iron, copper | Supply (section 6) |
| Shells | Factory | iron, explosives | Artillery, bunker guns |

Equipment is used up when a unit is made. It is not a per-unit loadout, which would need a separate asset for every combination.

*Example: the chain for one anti-tank gunner.* Mine iron and cut wood → factory makes 2 firearms (20 iron, 10 wood) → barracks trains the gunner (15 iron, 10 wood, 2 firearms). A player now needs a factory to field one, and could later buy firearms from another player.

## 4. Research tree

**Why:** one project at a time still applies, so choosing a branch is a real decision, and players will end up with different armies.

| Branch | Chain (what each step gives) |
|---|---|
| Industry | Improved Mining → Deep Mining. Petrochemicals (refinery fuel) → Explosives |
| Infantry | Firearms (machine gunners) → Anti-Tank Weapons → Field Fortification (dug in after 30 minutes) |
| Mobile | Cavalry Training → Motorisation (engines, armoured car) → Armoured Warfare (tank; also needs Advanced Manufacturing) |
| Artillery | Advanced Manufacturing → Ballistics (field artillery) → Siege Artillery (howitzer). Ballistics → Rangefinding (+1 range) |
| Engineering | Military Engineering (engineers, watchtower) → Defensive Engineering (bunker, capital bonus +10%; register G32) |
| Logistics | Military Logistics (+20% speed) → Field Supply (armies carry twice as much) |

*Example:* a player who wants tanks needs four projects (Cavalry Training, Motorisation, Advanced Manufacturing, Armoured Warfare). A neighbour can have anti-tank guns after two (Firearms, Anti-Tank Weapons), so tanks can be answered before they arrive.

`ResearchDefinition` needs new optional effects: unit bonuses, defence bonus, range and carrying capacity.

## 5. Buildings and ranged combat

### 5.1 Heavy weapons against buildings

Attacks on buildings work as today: every 5 minutes, `floor(total siege power * 0.25)` damage. One addition: the capital and the bunker are **fortified**, and units with siege power below 5 do a quarter of their damage to them.

*Example: time to destroy a capital (1,000 health), each force costing 1,000.*

| Attacker | Damage per strike | Time |
|---|---|---|
| 40 infantry | 2 (10 without fortification) | about 42 hours |
| 25 engineers | 37 | about 2 h 20 min |
| 5 siege howitzers | 37 | about 2 h 20 min from next to it |

Engineers have to stand beside the building. Howitzers can also bombard from 5 tiles away (5.3), at half the rate. An ordinary building is unchanged: 40 infantry still take an outpost (150 health) in 1 h 15 min.

### 5.2 Defensive fire

**Why:** so that an offline player is not defenceless against small raids (register G27, G28).

| Building | Effect | Example |
|---|---|---|
| Watchtower | Fires at enemies within 3 tiles every 5 minutes. Attack 50 soft, none against armour | Kills 1 infantry every 15 minutes: annoying to a raid, nothing to an army |
| Bunker | Fortified, gives cover. Fires within 3 tiles while manned and supplied with shells. Attack 80 soft, 80 armoured | 1 infantry every 10 minutes, 1 tank every 2 hours or so |

A damaged building stops firing, as it stops working now.

### 5.3 Bombardment

**Why:** an offensive ranged option, and a way to make a dug-in enemy move.

A new order: an army with artillery stands and fires every 10 game minutes at a building, an army or a battle within range.

- The target cannot shoot back unless it has artillery or a gun building in range. It has to close in, so the guns need an escort.
- Against a battle it hits only the enemy side.
- Against units, half of the fire ignores the screen. Dug in and cover still apply.
- A bombarded building does not bring its guards out by itself. With the defensive setting on, they go after the guns.
- It uses shells, so it cannot go on for ever.

*Example:* 5 field artillery fire on 20 infantry 4 tiles away. Each salvo does `5 * 30 * 0.1 = 15` damage, of which 10 gets through: 1 soldier every 10 minutes. The infantry's choices are to march 4 tiles and fight (losing their dug-in bonus), to leave, or to wait for help.

Range entry is calculated with `firstContact`, like guards today. This is the largest change to the simulation.

## 6. Supply

**Why:** war gets a running cost, long campaigns need planning, and supplies become worth trading and raiding.

Armies already have asset accounts, so supplies are ordinary ledger transfers.

| Units | Used per battle round |
|---|---|
| Foot soldiers and cavalry | 1 ammunition per 10 units, rounded up |
| Armoured cars and tanks | 1 ammunition and 1 fuel per 10 units, rounded up |
| Artillery and howitzers | 1 shell per 5 guns, rounded up |

An army carries enough for 24 rounds (2 game hours of fighting), loaded from a garrison. A garrison or capital within range refills it.

- Without ammunition a unit deals 40%. Without shells artillery does not fire. Without fuel vehicles deal 50% and move at half speed.
- The destroyer of an army or building takes part of its supplies (register G24).

*Example:* 40 infantry, 10 tanks and 5 artillery use 5 ammunition, 1 fuel and 1 shell a round, so they load 120, 24 and 24. In a 3-hour battle (36 rounds) they run dry after 2 hours unless a capital or garrison is close. Fighting near home is therefore cheaper than fighting far away.

Movement does not burn fuel at first. Pursuit changes courses without an order, which makes charging for distance fiddly.

## 7. Phases

Each phase can be played on its own and ends with tests, spec updates and a commit.

| # | Content | Main changes |
|---|---|---|
| 1 | `pnpm battle:sim` (win rates for two armies), soft and armoured attack, front and rear, flankers, retreat and wounds | `combat.ts`, unit schema |
| 2 | New units, items, recipes, research tree, placeholder art | Definitions, research effects, client lists |
| 3 | Terrain, dug in, cover, stances, battle report | Terrain lookup in the simulation, migration |
| 4 | Fortified buildings, watchtower, bunker | New occurrence in the simulation |
| 5 | Bombardment | New order, range shown on the map |
| 6 | Supply | Ledger, loading screen, resupply |

Tests in phases 1 and 3 should fix the intended counters, so that later balancing cannot undo them by accident:

- At equal cost, infantry beats cavalry, cavalry beats screened artillery, and screened artillery beats infantry.
- Dug-in machine guns beat infantry, and lose to them in the open.
- Dug-in anti-tank guns beat tanks, and lose to them in the open.

## 8. Left out on purpose

Air and naval units, morale, experience, weather, hex or grid tactics, and per-unit equipment. Each adds state or screens without much new choice at this stage. Food and farms would fit phase 6 later, but need a new resource and building.

## 9. Questions for the owner

1. Before or after Milestone 8 (trading)? New items make trading more interesting, and phases 1 and 2 do not depend on it.
2. Is supply wanted at all? It adds depth and also housekeeping.
3. Setting: the roster is roughly 1914 to 1940. Is that the intended flavour?
