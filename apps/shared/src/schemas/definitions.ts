import { z } from 'zod';

/**
 * Schemas for data-driven game definitions.
 *
 * Definitions (terrain, resources, and later buildings, units and recipes) are
 * plain data validated by these schemas, never classes. Adding a new terrain
 * type should only ever require adding a data entry. See spec section 6.2.
 */

/** Stable, machine-readable identifier: lowercase snake_case, e.g. `iron` or `forest`. */
export const definitionIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, 'Definition ids must be lowercase snake_case');

/**
 * How construction is permitted on a terrain.
 * - `general`: any building may be placed unless the building itself restricts its terrain.
 * - `restricted`: only buildings that explicitly list this terrain may be placed (e.g. mines on mountains).
 * - `none`: nothing may be built (e.g. water).
 */
export const constructionPolicySchema = z.enum(['general', 'restricted', 'none']);

/**
 * A way of getting about, such as `wheeled`. Terrain says which it stops (spec 12.8);
 * a new one needs no code.
 */
export const movementClassSchema = definitionIdSchema;

export const terrainDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  constructionPolicy: constructionPolicySchema,
  /**
   * Resource definition ids that may naturally occur as deposits on this terrain.
   * Used for map validation/generation; does not by itself create deposits.
   */
  naturalResources: z.array(definitionIdSchema),
  /**
   * How much reach of a capital or outpost it takes to cross a tile (spec 6.4).
   * Open ground costs 1; borders tend to end at what costs more.
   */
  landCost: z.number().min(1),
  /** What cannot cross it. */
  blocks: z.array(movementClassSchema).optional(),
  /** What the ground does in a battle, for the armies standing on it (spec 14.11). Omitted: nothing. */
  battle: z
    .object({
      /** Percent less damage that soft units take. */
      softCoverPercent: z.number().min(0).max(100),
      /** Percent less damage that armoured units take. */
      armouredCoverPercent: z.number().min(0).max(100),
      /** Percent less damage that armoured units deal. */
      armouredPenaltyPercent: z.number().min(0).max(100),
    })
    .optional(),
});

/** A category of goods, such as food, or of buildings, such as industry (spec 9.7). */
export const tagDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
});

const tagsSchema = z.array(definitionIdSchema).optional();

export const resourceCategorySchema = z.enum(['mineral', 'organic']);

export const resourceDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  category: resourceCategorySchema,
  tags: tagsSchema,
  /** Set for commodities, which the market trades in (spec 10.6). */
  market: z
    .object({
      /** What the market normally pays for one, in `config.money.currency`. */
      basePrice: z.number().positive(),
      /** How much players have to sell for the price to fall half way to its floor. */
      depth: z.number().int().positive(),
      /** How much more the market asks for one than it pays, as a fraction. An admin can change it. */
      spread: z.number().positive().max(1),
      /** How far the price typically drifts in a real day by itself, as a fraction. */
      volatility: z.number().nonnegative().max(1),
      /** Real days in which half of a drift away from the normal price is undone. */
      reversionDays: z.number().positive(),
      /** The normal price is this fraction higher in the middle of the peak month, and lower half a year on. */
      season: z
        .object({
          peakMonth: z.number().int().min(1).max(12),
          amplitude: z.number().positive().max(0.5),
        })
        .optional(),
    })
    .optional(),
});

export const abundanceGradeDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  /** Ordering from worst (lowest) to best. */
  rank: z.number().int().nonnegative(),
  /** Multiplier applied to a building's base extraction rate (spec 6.3, 7.2). */
  productionMultiplier: z.number().positive(),
});

/** Positive whole quantities keyed by asset definition id, e.g. `{ wood: 60, iron: 20 }`. */
export const assetAmountsSchema = z.record(definitionIdSchema, z.number().int().positive());

/**
 * Something that is needed: an asset, or with a `#` in front any asset that has
 * the tag, such as `#food` (spec 9.7).
 */
export const needIdSchema = z
  .string()
  .regex(/^#?[a-z][a-z0-9_]*$/, 'Use a definition id, or # and the id of a tag');

/** Positive whole quantities of what is needed, e.g. `{ eggs: 5, '#animal_feed': 2 }`. */
export const needsSchema = z.record(needIdSchema, z.number().int().positive());

/** What an aura raises (spec 7.6). */
export const auraStatSchema = z.enum([
  /** What buildings produce by themselves. */
  'production',
  /** How fast they carry out recipes. */
  'work_speed',
  /** How fast convoys go. It counts only if both ends of the way have it. */
  'convoy_speed',
]);

/** A share of something, in percent. */
const shareSchema = z.number().positive().max(100);

/** What taking a building down gives back (spec 7.8). */
export const salvageSchema = z.object({
  /** Part of the goods that were paid for it, rounded down. Coins are not materials. */
  refundPercent: z.number().min(0).max(100),
  /** Goods found in the rubble besides: between these amounts, by chance. */
  yields: z.record(
    definitionIdSchema,
    z
      .object({ min: z.number().int().nonnegative(), max: z.number().int().positive() })
      .refine((r) => r.min <= r.max, { message: 'The least cannot be more than the most' }),
  ),
});

export const buildingDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  tags: tagsSchema,
  placement: z.object({
    /** Every terrain this building may stand on, including `restricted` ones. */
    terrain: z.array(definitionIdSchema).min(1),
    /**
     * Set when the building works a resource deposit. The player picks one
     * deposit of a listed resource within `range` tiles (0 = own tile only,
     * 1 = also the 8 neighbours). A deposit serves one building at a time.
     */
    deposit: z
      .object({
        resources: z.array(definitionIdSchema).min(1),
        range: z.number().int().min(0).max(5),
      })
      .nullable(),
  }),
  construction: z.object({
    /** Any mixture of resources and items, coins included. Repairs cost a part of it. */
    cost: assetAmountsSchema,
    /**
     * Each one that a player has already makes their next this many times dearer
     * (spec 7.2). Worked out when it is ordered, so one that is lost takes its
     * share of the price with it.
     */
    costMultiplier: z.number().min(1).optional(),
    /** What taking it down gives back, where it differs from the world's rule. */
    salvage: salvageSchema.partial().optional(),
    /** Game minutes. */
    durationMinutes: z.number().int().nonnegative(),
    /** The first one each player builds costs nothing and completes instantly. */
    freeFirst: z.boolean(),
    /** So is the next, for a player whose last one was destroyed. Nobody is out of the game. */
    freeAfterLoss: z.boolean().optional(),
    /** Research the player must have completed to order it. */
    requiresResearch: definitionIdSchema.optional(),
    /** A building type of which the player must have a finished one to order it. */
    requiresBuilding: definitionIdSchema.optional(),
  }),
  production: z
    .object({
      /**
       * Units per game hour by resource, before abundance and efficiency multipliers.
       * A building that works a deposit puts out what that holds. For any other, its
       * owner chooses one of these; the first until they do.
       */
      baseRatePerHour: z.record(definitionIdSchema, z.number().positive()),
      /** Storage capacity, expressed as hours of production (spec 8.2). */
      storageHours: z.number().positive(),
      /** A harvest on top, every so many calendar months since it was built (spec 8.7). */
      seasonal: z
        .object({ everyMonths: z.number().int().positive(), yields: assetAmountsSchema })
        .optional(),
    })
    .nullable(),
  /**
   * How it carries out recipes (spec 11.2). In a `batch`, the default, the player
   * orders a quantity, pays for all of it and gets all of it at the end. A
   * `continuous` building is set to a recipe and repeats it one at a time, for as
   * long as its owner has the inputs. With `either`, the player switches between
   * the two: it takes batches unless it is set to a recipe.
   */
  recipeMode: z.enum(['batch', 'continuous', 'either']).optional(),
  /** Area effects while the building is active, in tiles from its centre. */
  effects: z
    .object({
      /** Goods can be moved by hand between the main inventory and stores within this distance. */
      inventoryRadius: z.number().positive(),
      /** The owner's armies within this distance load themselves and defend better. */
      supportRadius: z.number().positive(),
      /** The owner's armies within the support radius take this much less: damage / (1 + n/100). */
      defenceBonusPercent: z.number().nonnegative(),
    })
    .nullable(),
  /** It holds the land around it while active: others cannot build there (spec 6.4). */
  territory: z
    .object({
      /** In tiles of open ground. Other terrain uses it up faster: see `landCost`. */
      reach: z.number().min(1).max(32),
      /** Holds land by itself. Any other has to be connected to one that does. */
      independent: z.boolean(),
    })
    .optional(),
  /**
   * Paid straight into the owner's inventory while active, per game day. It
   * does not depend on deposits, so nobody can end up without any income.
   */
  incomePerDay: assetAmountsSchema.optional(),
  /** Set for buildings that generate research points while active (spec 11.1). */
  research: z.object({ pointsPerHour: z.number().positive() }).optional(),
  /**
   * Set for buildings that house units (spec 12.2). They come out and fight when
   * the building is attacked (spec 16.3).
   */
  garrison: z
    .object({
      /**
       * With the defensive setting on, they also attack every enemy who comes
       * this close, in tiles (spec 16.4). Null for buildings without the setting.
       */
      defensiveRadius: z.number().positive().nullable(),
    })
    .optional(),
  /**
   * Set for buildings that house builders (spec 7.4): the owner has this many more
   * while it is active and undamaged. Several buildings add up.
   */
  housesBuilders: z.number().int().positive().optional(),
  /**
   * Set for buildings that only work with enough people (spec 7.5): each one needs
   * this many housed people of its own.
   */
  peopleRequired: z.number().int().positive().optional(),
  /**
   * Set for warehouses (spec 8.9). They hold `capacity` goods and trophies in all.
   * If their owner wants it, those with `collects` take the goods from the buildings
   * within `radius` tiles, and those with `supplies` give those buildings what they
   * need. With neither, goods only come and go by hand or by convoy, and there is
   * no radius. One with `lootOnly` takes nothing but what its owner has looted, which
   * goes there by itself; everything can be taken out again.
   */
  storage: z
    .object({
      capacity: z.number().int().positive(),
      collects: z.boolean(),
      supplies: z.boolean(),
      radius: z.number().positive().optional(),
      lootOnly: z.boolean().optional(),
    })
    .refine((s) => (s.collects || s.supplies) === (s.radius !== undefined), {
      message: 'Storage needs a radius if it collects or supplies, and has none otherwise',
    })
    .refine((s) => !(s.collects && s.lootOnly), {
      message: 'Storage for loot cannot collect from buildings',
    })
    .optional(),
  /**
   * It destroys what is stored in it, so many things an hour, and each of them may
   * earn its owner a coin (spec 8.16). What is in it pays for nothing and supplies nobody.
   */
  recycles: z
    .object({
      perHour: z.number().int().positive(),
      coinChancePercent: z.number().min(0).max(100),
    })
    .optional(),
  /** The owner can trade while one of these is finished and undamaged (spec 10.3). */
  trading: z.boolean().optional(),
  /**
   * It can be told to buy and sell by itself (spec 10.7): at most `max` orders, and
   * `capacity` is how much bought goods it holds until they are collected. Needs `trading`.
   */
  tradeOrders: z
    .object({ max: z.number().int().positive(), capacity: z.number().int().positive() })
    .optional(),
  /** The owner can use the commodities market while one of these is finished and undamaged. */
  market: z.boolean().optional(),
  /** Gives its owner another account for money, which can be raided (spec 9.8). */
  bank: z.object({ limit: z.number().int().positive() }).optional(),
  /** Set for buildings that people live in (spec 7.5). They eat food every game hour. */
  housing: z.object({ capacity: z.number().int().positive() }).optional(),
  health: z.number().int().positive(),
  /** Its owner's armies close by take this percent less damage (spec 14.11). */
  cover: z.number().min(0).max(100).optional(),
  /** Only units with real siege power do full damage to it (spec 16.2). */
  fortified: z.boolean().optional(),
  /** It shoots at enemies who come close (spec 16.8). Not while damaged. */
  guns: z
    .object({
      range: z.number().positive(),
      /** Game time between volleys. */
      everyMinutes: z.number().positive(),
      attack: z.object({ soft: z.number().nonnegative(), armoured: z.number().nonnegative() }),
      /** Shells from the owner's inventory that each volley uses; 0 for none. */
      shells: z.number().int().nonnegative(),
      /** It only fires with units inside, or an army of its owner within its cover. */
      needsGarrison: z.boolean(),
    })
    .optional(),
  /** Whether it carries on while damaged. Other buildings stop until they are repaired. */
  worksWhileDamaged: z.boolean().optional(),
  /** How many of them can stand at once, finished or not (spec 7.7). */
  limit: z
    .object({
      perPlayer: z.number().int().positive().optional(),
      perWorld: z.number().int().positive().optional(),
    })
    .optional(),
  /**
   * What it needs every game hour. While it goes without, none of the abilities
   * below work (spec 7.6).
   */
  upkeep: needsSchema.optional(),
  /**
   * What it does for its owner's other buildings (spec 7.6). Of several buildings of
   * the same type the best counts; different types add up.
   */
  auras: z
    .array(
      z.object({
        stat: auraStatSchema,
        percent: z.number().positive(),
        /** In tiles; null for the whole world. */
        radius: z.number().positive().nullable(),
        /** Building ids, or tags with a `#`. Omitted: every building. */
        on: z.array(needIdSchema).min(1).optional(),
      }),
    )
    .min(1)
    .optional(),
  /** Takes a share of the goods of other players' convoys that pass this close (spec 8.11). */
  toll: z.object({ radius: z.number().positive(), percent: shareSchema }).optional(),
  /** Gets something back from battles that are fought this close (spec 14.13). */
  recovers: z
    .object({
      radius: z.number().positive(),
      /** Whose losses: those of its owner, or of anybody. */
      from: z.enum(['owner', 'anyone']),
      /** Soldiers, or equipment: units that can be captured. */
      units: z.enum(['soldiers', 'equipment']),
      percent: shareSchema,
      /** Goods for each unit. Omitted: the units themselves come back. */
      gives: assetAmountsSchema.optional(),
    })
    .optional(),
  /** Holds trophies, each of which earns its owner an income (spec 8.12). */
  exhibits: z
    .object({ capacity: z.number().int().positive(), incomePerDayEach: assetAmountsSchema })
    .optional(),
  /** Shows its owner what is hidden about others this close (spec 12.7). */
  reveals: z
    .object({
      radius: z.number().positive(),
      what: z.array(z.enum(['armies', 'garrisons', 'cargo'])).min(1),
    })
    .optional(),
});

/** A manufactured, fungible good. */
export const itemDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  tags: tagsSchema,
});

/** A kind of trophy: a unique asset awarded for winning a battle. */
export const trophyDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
});

/** Patterns with {placeholders}, and the words that can take the place of each. */
export const battleNamesSchema = z.object({
  patterns: z.array(z.string().min(1)).min(1),
  words: z.record(z.string(), z.array(z.string().min(1)).min(1)),
});

/** A size of army, from its smallest number of units up to that of the next tier. */
export const armyTierDefinitionSchema = z.object({
  id: definitionIdSchema,
  /** The word for it in the names of armies: "Squad". */
  name: z.string().regex(/^[A-Za-z]+$/, 'Use a single word'),
  minSize: z.number().int().positive(),
  /** Patterns with {tier}, {ordinal} and the {words} of `ArmyNames`. */
  patterns: z.array(z.string().min(1)).min(1),
  /** {ordinal} goes from 1st up to this. */
  highestOrdinal: z.number().int().positive(),
});

/** The words that can take the place of each {placeholder} in the names of armies. */
export const armyNamesSchema = battleNamesSchema.pick({ words: true });

export const unitKindSchema = z.enum(['soft', 'armoured']);
export const supplyResourceSchema = z.enum(['ammunition', 'fuel', 'shells']);

/** A military unit type. Units are fungible assets too (spec 12.1). */
export const unitDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  /** Decides which attack value of an enemy counts against it. */
  kind: unitKindSchema,
  /** Units in the rear are shielded by those in front (spec 14.3). */
  line: z.enum(['front', 'rear']),
  health: z.number().positive(),
  attack: z.object({ soft: z.number().nonnegative(), armoured: z.number().nonnegative() }),
  defence: z.number().nonnegative(),
  /** Gets past the front line to the units behind it. */
  flanker: z.boolean().optional(),
  /** Shoots at armoured units only, as long as there are any. */
  aimsAtArmour: z.boolean().optional(),
  /** How much more damage it deals from a dug-in army. */
  dugInAttackPercent: z.number().positive().optional(),
  /** Tiles from which it can bombard; artillery only. */
  range: z.number().positive().optional(),
  /** What it uses up in a round of battle: one of each per `per` units, rounded up per army. */
  supply: z.object({ per: z.number().int().positive(), uses: z.array(supplyResourceSchema) }),
  mobility: z.number().positive(),
  siegePower: z.number().nonnegative(),
  /** Equipment that an attacker can take from a building. Soldiers cannot be captured. */
  capturable: z.boolean(),
  /** For decoys: the unit that others take it for until they fight it (spec 12.7). */
  appearsAs: definitionIdSchema.optional(),
  /** How many times its share of enemy fire it draws. */
  drawsFire: z.number().positive().optional(),
});

/** Something a building can make. Amounts and duration are for a quantity of one. */
export const recipeDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  /** Building types that can carry out this recipe. */
  madeAt: z.array(definitionIdSchema).min(1),
  inputs: needsSchema,
  outputs: assetAmountsSchema,
  /** Game minutes. */
  durationMinutes: z.number().int().positive(),
  /** Research the player must have completed, if any. */
  requiresResearch: definitionIdSchema.nullable(),
});

export const researchDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  /** Research points needed to complete it. */
  points: z.number().int().positive(),
  /** Paid once, when the project starts: any mixture of resources and items, coins included. */
  cost: assetAmountsSchema,
  /** Research that must be completed first. */
  prerequisites: z.array(definitionIdSchema),
  /** Raises the output of every building producing these. Bonuses add up. */
  productionBonus: z
    .object({
      resources: z.array(definitionIdSchema).min(1),
      percent: z.number().positive(),
    })
    .nullable(),
  /** Makes every army of the player faster (spec 12.5). Bonuses add up. */
  armySpeedPercent: z.number().positive().optional(),
  /** Added to the defence bonus of the player's capitals (spec 16.6). */
  defenceBonusPercent: z.number().positive().optional(),
  /** Tiles added to the range of the player's artillery. */
  rangeBonus: z.number().positive().optional(),
  /** Added to the supplies an army of the player can carry. */
  supplyCapacityPercent: z.number().positive().optional(),
  /** Game minutes after which a standing army of the player is dug in. */
  digInMinutes: z.number().positive().optional(),
  /** Makes every convoy of the player faster. */
  convoySpeedPercent: z.number().positive().optional(),
  /** Added to the number of convoys that the player can have. */
  convoyLimit: z.number().int().positive().optional(),
  /** Added to the share of soldiers that the player's hospitals save. */
  recoveryPercent: z.number().positive().optional(),
});

export const gameConfigSchema = z.object({
  startingGrant: assetAmountsSchema,
  salvage: salvageSchema,
  research: z.object({
    /** How many projects a player can line up behind the one in progress (spec 11.1). */
    queueLength: z.number().int().nonnegative(),
  }),
  /** How much of each item fits into the main inventory. */
  mainInventoryLimit: z.number().int().positive(),
  autoCollectionIntervalMinutes: z.number().int().positive(),
  /** Goods go on moving to stores by themselves for this many real hours after a player has left. */
  offlineCollectionHours: z.number().nonnegative(),
  /** Units can be moved from where they were made to a garrison this many tiles away. */
  unitTransferRange: z.number().positive(),
  /** Largest quantity of a recipe in one job. */
  maxJobQuantity: z.number().int().positive(),
  army: z.object({
    /** Tiles per game hour for units of mobility 1, before the size of the army counts. */
    baseSpeed: z.number().positive(),
    /** How strongly a larger army is slowed down (spec 12.5). */
    sizeCoefficient: z.number().nonnegative(),
    /** Units change between an army and another army or a garrison within this many tiles. */
    /** Which terrain stops an army: see `blocks` of the terrain. */
    movement: movementClassSchema,
    interactionRange: z.number().positive(),
    maxPerPlayer: z.number().int().positive(),
  }),
  battle: z.object({
    /** Armies of different players fight within this many tiles, and a battle is this wide. */
    engagementRadius: z.number().positive(),
    /** Game time between rounds. */
    roundMinutes: z.number().positive(),
    /** Part of a side's attack that is dealt as damage each round: how fast battles go. */
    damageRate: z.number().positive(),
    /** A unit with this much defence takes half the damage. */
    defenceScale: z.number().positive(),
    /** Rear units are shielded by the front line of their side (spec 14.3). */
    screen: z.object({
      /** Front health needed for each point of rear health to shield it fully. */
      frontHealthPerRear: z.number().positive(),
      /** Part of the fire on rear units that a full screen takes over. */
      strength: z.number().min(0).max(1),
    }),
    /** Part of a flanker's attack that goes straight at the rear. */
    flankShare: z.number().min(0).max(1),
    /** Cover, digging in and the like never reduce damage by more than this part. */
    minimumDamage: z.number().positive().max(1),
    /** An army that has stood still this long before a battle takes less damage. */
    dugIn: z.object({ minutes: z.number().positive(), takenPercent: z.number().min(0).max(100) }),
    stances: z.object({
      assault: z.object({
        dealtPercent: z.number(),
        takenPercent: z.number(),
        /** Part of the protection of dug-in enemies that an assault does away with. */
        dugInBreak: z.number().min(0).max(1),
      }),
      hold: z.object({
        dealtPercent: z.number(),
        takenPercent: z.number(),
        retreatLossFactor: z.number().positive(),
      }),
    }),
    /** An army within this many tiles of a building with cover gets it. */
    coverRange: z.number().positive(),
    /** Wounds heal evenly over this much game time. */
    woundHealMinutes: z.number().positive(),
    /** Units left behind when an army leaves a battle. */
    retreatLossPercent: z.number().min(0).max(100),
    /** More left behind when the enemy has one flanker for this many of them. */
    flankedRetreat: z.object({
      percent: z.number().min(0).max(100),
      flankerPer: z.number().int().positive(),
      /** Applies when the enemy has flankers and the retreating army as many. */
      screenedFactor: z.number().min(0).max(1),
    }),
    /** How long an army that got away cannot be drawn into another battle. */
    truceMinutes: z.number().nonnegative(),
    /** There is no trophy unless each side had this many units in the battle at one time. */
    trophyMinimumForce: z.number().int().positive(),
    luck: z.object({
      /** Between equals: at 1, a round deals anything from no damage to three times the usual. */
      max: z.number().min(0).max(1),
      /** Without effect once the weaker side has this part of the other's strength, or less. */
      vanishesAt: z.number().min(0).lt(1),
    }),
  }),
  /** Attacks on buildings (spec 16). */
  siege: z.object({
    /** An army attacks from this many tiles away. */
    range: z.number().positive(),
    /** Game time between strikes. */
    strikeMinutes: z.number().positive(),
    /** Part of an army's siege power that is dealt as damage each strike, rounded down. */
    damageRate: z.number().positive(),
    /** Part of the goods and equipment in a building that its destroyer takes, rounded down. */
    lootPercent: z.number().min(0).max(100),
    /** Units with less siege power than this do less against a fortified building. */
    fortifiedSiegePower: z.number().nonnegative(),
    /** The part of their damage that they still do. */
    fortifiedDamage: z.number().min(0).max(1),
    /** Game time between volleys of a bombardment. */
    bombardMinutes: z.number().positive(),
  }),
  /** What armies use up (spec 14.9). */
  supply: z.object({
    /** An army carries supplies for this many rounds of battle. */
    rounds: z.number().int().positive(),
    /** Damage still dealt with no ammunition at all, as a part. */
    withoutAmmunition: z.number().min(0).max(1),
    /** Damage still dealt by vehicles with no fuel, as a part. */
    withoutFuel: z.number().min(0).max(1),
    /** Speed of vehicles with no fuel, as a part. */
    speedWithoutFuel: z.number().positive().max(1),
    /** Part of a destroyed army's supplies that its destroyer takes. */
    capturedShare: z.number().min(0).max(1),
  }),
  /** Goods on their way between stores (spec 8.10). */
  convoy: z.object({
    /** Tiles per game hour, whatever it carries. */
    speed: z.number().positive(),
    /** Which terrain stops it: see `blocks` of the terrain. */
    movement: movementClassSchema,
    /** Game minutes that a convoy which found no way waits, before it turns back. */
    strandedWaitMinutes: z.number().positive(),
    /** How many a player can have, on the road or on a schedule. Trades and plunder do not count. */
    maxPerPlayer: z.number().int().positive(),
    /** An army raids a convoy from this many tiles away. */
    raidRange: z.number().positive(),
    /** How many goods each unit of an army can carry off in a raid. */
    plunderPerUnit: z.number().int().positive(),
    /** Game time after a raid in which neither the convoy nor the plunder can be raided. */
    raidPauseMinutes: z.number().positive(),
    /** Convoys on a schedule only go between stores of this capacity or more (spec 8.15). */
    scheduleMinCapacity: z.number().int().positive(),
    /** Game time from one departure to the next. */
    scheduleMinutes: z.object({
      min: z.number().int().positive(),
      max: z.number().int().positive(),
    }),
  }),
  /** How far a building can be from the store that it delivers to or draws from (spec 8.14). */
  storeLinkRange: z.number().positive(),
  /** Trade offers (spec 10). */
  trade: z.object({
    /** Open offers that one player can have at once. */
    maxOpenOffers: z.number().int().positive(),
    /** Real hours an offer stays open, unless its maker says otherwise, and at most. */
    defaultHours: z.number().int().positive(),
    maxHours: z.number().int().positive(),
    /** Real hours that an offer stays open which a trade order has posted (spec 10.7). */
    orderHours: z.number().int().positive(),
  }),
  /** Money and accounts (spec 9.8). */
  money: z.object({
    /** The asset that is money. It is kept in accounts, never in a store. */
    currency: definitionIdSchema,
    name: z.string().min(1),
    /** What the account that every player has can hold. It cannot be raided. */
    defaultLimit: z.number().int().positive(),
    /** How much of the money in a bank those who destroy it carry off on the way, in percent. */
    raidPercent: z.number().min(0).max(100),
  }),
  /** The commodities market (spec 10.6). */
  market: z.object({
    /** The part of its price that selling cannot push a commodity below, however much is sold. */
    priceFloor: z.number().positive().lt(1),
    /** Real time between price steps. */
    stepMinutes: z
      .number()
      .int()
      .positive()
      .refine((n) => 60 % n === 0, 'An hour must be a whole number of steps'),
    /** How much a price can move in one step without an order, up or down. Every spread is larger. */
    maxStepPercent: z.number().positive().max(10),
    /** Real hours in which half of what orders did to a price is forgotten. */
    pressureHalfLifeHours: z.number().positive(),
    /** Real hours in which half of the way to a price that an admin aims for is covered. */
    targetHalfLifeHours: z.number().positive(),
    /**
     * Slow changes of direction on top of the noise. `strength` is their usual
     * size compared to the noise of one step.
     */
    trend: z.object({ halfLifeHours: z.number().positive(), strength: z.number().nonnegative() }),
    /** Merchants from elsewhere, who fill the stock up to this part of `depth`, and no further. */
    merchants: z.object({
      stockShare: z.number().nonnegative(),
      /** Of that level, each real hour. */
      percentPerHour: z.number().positive().max(100),
    }),
  }),
  /** Percent of every balance per real day. The default of a world setting (spec 22.5). */
  serverTariffPercent: z.number().min(0).max(100),
  /** Taken for the server from the money side of every order on the market. */
  marketTaxPercent: z.number().min(0).max(100),
  /** Construction and repairs (spec 7.4). */
  construction: z.object({
    /** Builders that every player has, without any building that houses more. Each works on one project. */
    baseBuilders: z.number().int().positive(),
    /** Game time that every repair takes, however great the damage. */
    repairMinutes: z.number().positive(),
  }),
  /** Full repair of a building about to fall, compared to building a new one. */
  repairCostPercent: z.number().nonnegative(),
  /** People and their food (spec 7.5). All amounts are per house and game hour. */
  population: z.object({
    /** What people eat: a tag, or one asset. */
    eats: needIdSchema,
    growthPerHour: z.number().int().positive(),
    declinePerHour: z.number().int().positive(),
    /** How many people one unit of food feeds for an hour. */
    peoplePerFood: z.number().int().positive(),
  }),
});

export type AuraStat = z.infer<typeof auraStatSchema>;
export type TagDefinition = z.infer<typeof tagDefinitionSchema>;
export type Needs = z.infer<typeof needsSchema>;
export type AssetAmounts = z.infer<typeof assetAmountsSchema>;
export type BuildingDefinition = z.infer<typeof buildingDefinitionSchema>;
export type ItemDefinition = z.infer<typeof itemDefinitionSchema>;
export type TrophyDefinition = z.infer<typeof trophyDefinitionSchema>;
export type BattleNames = z.infer<typeof battleNamesSchema>;
export type ArmyTierDefinition = z.infer<typeof armyTierDefinitionSchema>;
export type ArmyNames = z.infer<typeof armyNamesSchema>;
export type UnitDefinition = z.infer<typeof unitDefinitionSchema>;
export type UnitKind = z.infer<typeof unitKindSchema>;
export type SupplyResource = z.infer<typeof supplyResourceSchema>;
export type RecipeDefinition = z.infer<typeof recipeDefinitionSchema>;
export type ResearchDefinition = z.infer<typeof researchDefinitionSchema>;
export type GameConfig = z.infer<typeof gameConfigSchema>;
export type ConstructionPolicy = z.infer<typeof constructionPolicySchema>;
export type TerrainDefinition = z.infer<typeof terrainDefinitionSchema>;
export type ResourceCategory = z.infer<typeof resourceCategorySchema>;
export type ResourceDefinition = z.infer<typeof resourceDefinitionSchema>;
export type AbundanceGradeDefinition = z.infer<typeof abundanceGradeDefinitionSchema>;
