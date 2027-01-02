# Military

## Units

| Unit            | Attack soft / armour | Health | Defence | Mobility | Siege | Role                                                       |
| --------------- | -------------------- | ------ | ------- | -------- | ----- | ---------------------------------------------------------- |
| Infantry        | 4 / 1                | 10     | 5       | 1        | 1     | The cheapest body; the front line for everything else      |
| Cavalry         | 8 / 1                | 12     | 3       | 1.8      | 0.5   | Flanker: half its fire goes straight to the rear. Raids    |
| Machine gunners | 14 / 0               | 10     | 5       | 0.8      | 0     | Half as strong again when dug in. Holds ground             |
| Anti-tank crew  | 2 / 20               | 10     | 5       | 0.8      | 2     | Aims at armour, half as strong again when dug in           |
| Engineers       | 2 / 2                | 10     | 4       | 1        | 6     | Break fortified buildings                                  |
| Armoured car    | 14 / 4               | 30     | 10      | 2        | 2     | Fast flanker. Needs ammunition and fuel                    |
| Tank            | 24 / 30              | 60     | 25      | 0.7      | 8     | Beats everything in the open. Needs ammunition and fuel    |
| Field artillery | 30 / 8               | 15     | 1       | 0.6      | 10    | Rear. Bombards at 4 tiles. Needs shells                    |
| Siege howitzer  | 6 / 4                | 20     | 1       | 0.4      | 30    | Rear. Bombards at 5 tiles. Ruins buildings, poor in battle |
| Inflatable tank | 0 / 0                | 6      | 0       | 1.5      | 0     | Looks like a tank to others and draws eight times the fire |

Equal amounts of raw material, standing in the open with full supplies, win this often (100 simulated battles,
row against column):

|                 | Infantry | Cavalry | Machine g. | Anti-tank | Arm. car | Tank | Artillery |
| --------------- | -------- | ------- | ---------- | --------- | -------- | ---- | --------- |
| Infantry        | –        | 86%     | 94%        | 100%      | 0%       | 0%   | 100%      |
| Cavalry         | 12%      | –       | 74%        | 100%      | 0%       | 0%   | 95%       |
| Machine gunners | 4%       | 36%     | –          | 100%      | 0%       | 0%   | 84%       |
| Anti-tank       | 0%       | 0%      | 0%         | –         | 99%      | 0%   | 0%        |
| Armoured car    | 100%     | 100%    | 100%       | 0%        | –        | 0%   | 100%      |
| Tank            | 100%     | 100%    | 100%       | 99%       | 100%     | –    | 100%      |

The same comparison, with one thing changed:

- **Dug-in anti-tank crews beat tanks 91%** of the time, and dug-in machine gunners beat infantry 95%. These
  two are defensive units: bring them early and let them stand.
- Infantry attacking dug-in infantry wins 1%; on _assault_ 15%.
- Half infantry, half artillery beats machine gunners 92%, but loses to cavalry three times in four.

Armour costs more than materials: it needs research, engines and fuel. Try your own fights with
`pnpm battle:sim "infantry=100" "cavalry=60"`.

## Armies

- Units start in the building that made them. Form an army from a garrison (barracks, outpost, bunker, capital,
  university). Units move by hand from a factory to a garrison within 6 tiles.
- You can have 20 armies.
- Speed: `8 tiles/h × average mobility ÷ (1 + 0.05 × ln(1 + size)) × research`. Big armies are a little slower.
  Vehicles without fuel move at half speed. The speed is fixed when it departs.
- Armies go round water and mountains. Ordered to a place without a way, they go as close as they can.

## Supplies

Armies carry ammunition, fuel and shells for **24 rounds** of battle (two hours), twice that with Field Supply.

- They load by themselves at your own garrisons (within 1 tile), within the support area of your capital (6
  tiles), and near a warehouse that is set to supply.
- Goods come from supplying warehouses nearest first, then the main inventory.
- Without ammunition an army fights at 40%, vehicles without fuel at 50%. Guns without shells do not fire.
- The winner takes half of what a destroyed army carried.

## Battles

Armies of different owners within **2 tiles** of each other fight, always, unless a truce or safe conduct is in
force. Rounds take 5 minutes, and both sides fire at the same time.

### How fire is spread

- Units in **front** screen the rear. With front health at least twice that of the rear, the rear takes only a fifth
  of its normal share. An artillery force without a front dies fast.
- **Flankers** send half their fire straight to the rear.
- Units that aim at armour prefer armour while there is any.

### What changes the damage

| Effect                             | Damage you take                      | Damage you deal             |
| ---------------------------------- | ------------------------------------ | --------------------------- |
| Dug in (stood for 60 min)          | −25%; half of that against _assault_ | Machine gun, anti-tank +50% |
| Forest                             | Soft −25%                            | Armour −25%                 |
| Hills                              | −20%                                 |                             |
| Within 1 tile of barracks, outpost | −15%                                 |                             |
| Within 1 tile of a bunker          | −40%                                 |                             |
| Near your own capital (6 tiles)    | Divided by 1.2, more with research   |                             |
| Stance _assault_                   | +25%                                 | +25%                        |
| Stance _hold_                      | −25%                                 | −25%; retreat costs double  |

The effects multiply, but never take away more than half. Each side's luck varies every round. It matters most
between equals, and not at all when one side is twice as strong.

Wounds heal within 6 hours. A wounded army is weaker than its numbers say.

### Retreat

Ordering an army away ends its part in the battle. It takes one more round without firing back, and loses 5%:
5% more against enough enemy flankers, half with flankers of your own, double on _hold_. Then it has a 30-minute
truce, which ends if it attacks, raids or bombards. **Retreat early**: losses follow strength, so a lost battle gets
worse every round.

### Several sides

An army that arrives joins the side of its owner, or the one you ordered, or the one against the army it pursued,
or the one against the nearest. Victors stand side by side in peace until one is given a new order.

### After the battle

Every player with a surviving army on the winning side gets a trophy, if both sides had at least 5 units at the
same time. Hospitals and scrapyards in reach return their share.

## Attacking buildings

1. Move within **1 tile** and attack. Garrison troops come out first and must be beaten.
2. Then the army strikes every 5 minutes for a quarter of its siege power.
3. A **fortified** building (capital, bunker, Clock Tower) takes a quarter of that from units with siege power below 5. Only engineers, tanks, artillery and howitzers count in full.

Example: 20 engineers do 20 × 6 × 0.25 = 30 per strike. A capital of 1,000 health falls in 34 strikes, under three
hours. With 20 infantry, it is 1 per strike. An army that would do 0 is refused.

A garrison with its **defensive** setting on attacks enemies that come within 2 tiles. It is off at first.

### Guns of buildings

Watchtowers and bunkers fire at the nearest enemy within 3 tiles every 5 minutes. A bunker needs a garrison or an
army of yours beside it, and a shell for each shot.

### Bombardment

Artillery fires every 10 minutes from a distance: 4 tiles, howitzers 5, one more with Rangefinding. A mixed battery
uses the shortest range of its guns. Half the fire passes over the front line. A standing target that can reach back
fires back. You get no loot and no captured equipment this way, so bombard to weaken, then assault to take.

## Playing it well

- **Attack:** infantry in front, artillery behind, cavalry or armoured cars against batteries, engineers for
  walls. Start from a depot, and arrive with full supplies.
- **Defend:** stand beside a bunker on a hill, dug in, near a supplying warehouse. That is the strongest place there
  is.
- **Against tanks:** dug-in anti-tank crews in a forest, with infantry in front.
- **Deceive:** inflatable tanks scare others off and absorb fire, and carry no weight in supplies.
- **Bleed a stronger player:** raid convoys, damage the outpost that connects their land, and bombard producers:
  one hit stops them until repaired.
