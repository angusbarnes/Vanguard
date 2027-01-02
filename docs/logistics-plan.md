# Logistics and commerce overhaul: plan

Scope as asked for by the owner on 2026-12-31, between Milestones 8 and 9. This file records the decisions and the order of work. The rules as they are now: [logistics](gameplay/logistics.md) and [economy](economy.md). Section numbers refer to the [old specification](archive/specification.md).

**Status:** complete, 2026-12-31.

## 1. Words

| Word               | Meaning                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Main inventory** | The player's central account, as before. It is reached through any own capital.                                                          |
| **Store**          | A place that goods can leave from and arrive at: a warehouse, or a capital, which stands for the main inventory.                         |
| **Tag**            | A category of goods, such as `food`. A recipe or a house can ask for `#food` instead of one asset.                                       |
| **Convoy**         | Goods on their way between two stores. Nobody builds or owns convoys as units: one appears when goods are sent and goes when it arrives. |

## 2. Decisions

1. **The main inventory stays.** Replacing it would touch every cost in the game. Warehouses are added beside it.
2. **Warehouses do not teleport.** Goods move by hand between the main inventory and a warehouse at once only within the collection radius of a capital. Anywhere else they need a convoy. Otherwise the main inventory would be a free convoy to everywhere.
3. **Costs of construction, repairs and research** are paid from the main inventory and then from the warehouses, oldest first. Auto collection takes precedence over capitals, so without this a warehouse beside a capital would lock a player's own wood away.
4. **Auto supply is a draw, not a push.** What a building needs is taken from the warehouse at the moment it is needed: food for houses, inputs for recipes, shells for bunkers, ammunition, fuel and shells for armies at a garrison. Nothing has to be stocked twice, and nothing gets stuck in a building.
5. **What a building needs follows from its definition**, so a new building type is supplied without any new code.
6. **Capacity** counts every good and every trophy as one. Convoys on their way reserve their space. Goods that come back (a cancelled offer, a convoy with nowhere else to go) are let in even if there is no room: nothing is lost to a full warehouse.
7. **Units are not goods.** They stay in garrisons.
8. **Tags are data** on resources and items. An input written `#animal_feed` takes anything with that tag, in the order in which the goods are defined.
9. **`food` the asset becomes "Rations"**, tagged `food`. Nobody grows it any more, existing stocks are eaten first. Changing its id would mean rewriting the ledger's history.
10. **Farms grow one crop at a time**, chosen by the owner: potatoes, wheat or corn. Every third calendar month of its life a farm also yields sunflowers.
11. **Animals are recipes.** Chicken and cow farms turn `#animal_feed` into food, over and over. Chickens are raised from chicks, which another chicken farm hatches. Eggs need no chicks.
12. **Money.** The game had none, so there is a new item, coins, that only the market creates and destroys. Gold stays a commodity.
13. **Market price.** `price(stock) = base × (floor + (1 − floor) × depth / (depth + stock))`. A sale or purchase is charged the area under this curve, so splitting an order changes nothing. Buying costs a few percent more than selling pays. The market can only sell what is in its account, and only players put anything there.
14. **Trading posts** take over what banks did for trade. An offer can go to one player or, as a listing, to everyone; the first to accept has it.
15. **Goods in a trade travel by convoy** from the store they were offered from to the store the other side chose, and the same for the payment. They belong to the receiver from the moment of acceptance, who bears the risk of the road. The other party of the trade cannot raid them.
16. **Raids.** An army is sent after a convoy, or told to raid every foreign convoy that comes close. It takes as much as its size allows. The plunder forms a convoy of its own to the raider's nearest store, which can be raided in turn. An army of the convoy's owner close by has to be fought first.
17. **Convoys are part of the military simulation**, because raids and arrivals must happen in the right order with battles, however late the worker is.

The brief says "The convoy is not needed". It is read as: a player does not need to build or own a convoy.

## 3. Order of work

Each step is a commit with its tests.

1. Tags, crops, animal farms, fisheries, sunflowers
2. Warehouses: storage, naming, auto collection, auto supply, paying from them
3. Convoys and raids
4. Trading posts, listings, delivery by convoy
5. The commodities market
6. Factories that can work continuously
7. Client: panels, map layers, art
8. Documentation
