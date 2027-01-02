# Production, people and research

## Extraction

`rate = base rate × grade of the deposit × (1 + (research % + aura %) / 100)`

| Building   | Per game hour (moderate deposit) | Needs                        |
| ---------- | -------------------------------- | ---------------------------- |
| Mine       | iron 10, copper 8, gold 3        | the deposit on its tile      |
| Oil rig    | crude oil 50                     | a deposit in water           |
| Lumbermill | wood 12                          | wood within 1 tile           |
| Farm       | potatoes, wheat or corn 20       | nothing; you choose the crop |
| Fishery    | fish 15                          | water                        |
| Apiary     | honey 5                          | a farm of yours              |

Grades: poor ×0.5, moderate ×1, rich ×1.5, exceptional ×2. Percentages are added together, not multiplied.

- A producer holds **12 hours** of output (apiary 24), then stops. Better output also means more storage.
- Changing the crop of a farm keeps what has grown.
- **Sunflowers** grow differently: 200 at once every three calendar months since the farm was built.

## Collection: how goods leave a producer

Every game hour, each of your buildings hands over what it holds:

1. If you chose a store for it ([a link](logistics.md#links)), to **that store only**.
2. Otherwise to your warehouses and storage huts that collect and have it in reach, nearest first.
3. With neither, the goods **stay in the building**. Capitals do not collect.

What does not fit waits in the building. Collecting one building by hand brings its goods to your main
inventory; _Collect all_ uses the stores first and then the main inventory.

## Manufacturing

- **Batch:** order up to 100 at a time. All inputs are paid when you start, and the output arrives at the
  end. One job per building. A job can't be cancelled.
- **Continuous:** the building repeats one unit at a time while there are inputs, and tries again by itself
  when inputs arrive. Stopping it finishes the unit in progress. Factories and the film studio do either;
  refineries and animal farms only run continuously; the barracks only makes batches.
- Inputs come from [the building's own supplies](../economy.md#supplies-of-a-building): the store you linked,
  or else supplying warehouses in reach and then the main inventory.
- The speed is fixed when a job starts. A power station finished later helps the next job.
- **Manufactured goods have no storage limit** in the building that made them, but can be looted there.

Chains worth knowing:

- Crude oil → **fuel** (factory 20→10, or refinery 20→15 after Petrochemicals).
- Iron + copper → **ammunition**. Crude oil + copper → **explosives**. Iron + explosives → **shells**.
- Iron + wood → **firearms**, for machine gunners and anti-tank crews. Iron + copper → **engines**, for vehicles.
- Wheat or corn feeds animals: eggs → chicks → poultry, and steak. **Meat multiplies food**: 20 feed make
  50 steak, and all food counts the same for feeding people.

## Every game hour

In this order: collection, recycling, upkeep for the hour to come, feeding. So what was just collected can
pay the upkeep and feed people.

## People and food

- Houses grow by 10 people an hour up to 50 while fed, and lose 10 an hour while not. Ten people eat 1 food.
- Food is anything tagged as food: potatoes, fish, honey, eggs, poultry, steak and old rations.
- The oldest houses eat first. Food comes from linked or supplying stores, the main inventory, and then
  straight from your farms.
- People decide how many **builders' huts** work (100 people each). Nothing else needs them at present.
- A damaged house does not grow.

Two houses support one hut, and eat 10 food an hour: half a farm. That is a cheap sixth builder.

## Research

- One project at a time, two more in the queue, **all paid when ordered** and not refundable.
- Finished, undamaged universities add up: 10 points an hour each. A project of 100 points takes ten hours
  with one and five with two.
- A queued project may depend on one ahead of it in the queue.

What to research depends on your plan:

| You want                  | Path                                                                           |
| ------------------------- | ------------------------------------------------------------------------------ |
| More materials            | Improved Mining, Deep Mining (+25% iron, copper and gold each)                 |
| Armoured columns          | Motorisation → Armoured Warfare; Petrochemicals for fuel; Military Logistics   |
| Strong defence            | Firearms, Field Fortification (dig in after 30 minutes), Defensive Engineering |
| To break fortified places | Explosives, Ballistics, Siege Artillery, Rangefinding (+1 tile)                |
| To live from trade        | Railways, Dispatch Offices, Freight Network, Customs Law                       |
| To lose fewer soldiers    | Field Medicine, Antibiotics; Salvage for vehicles                              |

## Buildings with abilities

| Building        | What it does                                                                           |
| --------------- | -------------------------------------------------------------------------------------- |
| Apiary          | +25% output for farms and animal farms within 3 tiles                                  |
| Power station   | +50% work speed for industry within 4 tiles; burns 2 fuel an hour                      |
| Railway station | +200% speed for convoys between two stores that **both** have a station within 3 tiles |
| Customs house   | Takes 5% of the goods of foreign convoys within 3 tiles, once per player and convoy    |
| Museum          | Up to 30 trophies, 40 coins a day each; they are lost if it is destroyed               |
| Field hospital  | Returns 25% of your fallen soldiers within 8 tiles                                     |
| Scrapyard       | Recovers material from 50% of the equipment lost by **anyone** within 10 tiles         |
| Radio tower     | Shows armies, garrisons and cargo within 12 tiles                                      |
| Clock Tower     | +15% to production, work speed and convoys of its owner, everywhere. One in the world  |

Auras of **different** types add up; two of the same type do not. So one power station per cluster is
enough. Without its upkeep a building loses its abilities until it is paid again.
