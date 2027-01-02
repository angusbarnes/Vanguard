# Buildings and land

Costs, sizes and times of each building are on its card in the game. What every field of a building
definition does is in [configuration/buildings.md](../configuration/buildings.md).

## Where you can build

One building per tile. The server checks these in order and reports the first that fails:

1. The tile exists, and its **terrain** allows the building. Mountains and water take only buildings that
   name them (mine, rig, fishery, bunker, refinery and so on).
2. Nothing stands there.
3. A building that needs a **deposit** has an unused one in range: a mine or rig on the tile itself, a
   lumbermill within 1 tile (diagonals count). A deposit serves one building at a time.
4. The tile is not on **somebody else's land**.

Then, for you as a player: limits (one museum each, one Clock Tower in the world), research, a building
that must already stand (a chicken farm needs a farm), and payment.

## Land

Capitals and connected outposts hold land, and nobody else can build on it.

- Reach spreads from tile to tile and **rough terrain costs more**: grassland 1, desert 1.15, forest 1.3,
  hills 1.5, mountains and water 2.2. A capital has 8.5 to spend, an outpost 5.5.
- Where two claims overlap, **the older one keeps the tile**.
- **Outposts must be connected**: an outpost holds land only while it stands in land that is linked back to
  one of your capitals. Lose the one in the middle and the chain beyond it is gone.
- **A damaged outpost holds nothing until it is repaired.** A damaged capital keeps its land.
- Land is worked out from what stands. Existing buildings on land that changes hands stay and keep working.

To grow: put outposts near the edge of your land, in open terrain, with each pair of links backed up by a
second route. To cut off a neighbour: damage the outpost that the others depend on.

## Building

- You have **5 builders**, and one more for each builders' hut whose people need is met. Each takes one
  project. Further projects wait in the order you gave them, **already paid for**.
- The cost is paid when you order. [How it is paid](../economy.md#paying-for-orders): by default from your
  main inventory and all your warehouses, wherever they are.
- If you lack materials and have a working bank, you can have the rest bought from the market as you order.
- The **first** capital, mine, lumbermill, farm and storage hut are free and instant.
- If an enemy destroys your **last** capital, the next is free and instant again. Taking it down yourself
  does not count.
- Each further capital costs three times the one before.

### Cancelling and taking down

| What you do               | What comes back                                        |
| ------------------------- | ------------------------------------------------------ |
| Cancel a construction     | Everything that was paid                               |
| Take down a building      | 25% of the goods (never coins), and 100 to 1,000 scrap |
| Take down a free building | No refund of its cost, because nothing was paid        |

It goes to your chosen store, then the main inventory, then warehouses nearest first. If it does not all
fit, nothing happens and you are told. You can't take down a building with units inside, a store
with goods in it, or anything under attack.

## Damage and repair

- **A building stops working at the first hit** and stays stopped until repaired: no production, no
  research, no collection, no trading. Only the capital works on while damaged.
- A repair costs 80% of the base cost for the share of health that is missing, and takes 20 minutes. It
  needs a builder and is refused while under siege.
- A hit during the repair cancels it and returns the materials.
- A job in a damaged building waits and then goes on.

## When a building is destroyed

- With an enemy army there, **half of the goods** in it go to the attacker by way of their nearest keep with
  room, else their main inventory. Destroyed from a distance by guns, there is no loot.
- Soldiers inside are lost. Half of the vehicles and guns join the army that struck last.
- A bank gives up money in step with the damage it takes, up to half in total. The rest is lost with it.
- Trophies in a warehouse return to you. **Trophies in a museum go to the destroyer.**
- Its links, convoy schedules, trade orders and offers end. Convoys on the way turn to your next store.

## Buildings that change hands

A building can be part of a trade. It goes with its contents; its defensive setting, links, schedules,
trade orders and continuous recipe are cleared, and what it had earned until then is the old owner's.
