import type { GameConfig } from '../schemas/definitions';

/** World-wide balance settings that do not belong to a single definition (spec 22.4). */
export const GAME_CONFIG = {
  /** Granted once, when a player first enters the world. */
  startingGrant: { wood: 500, iron: 200, copper: 100, gold: 50, crude_oil: 10 },
  /**
   * How much of each item the main inventory takes (spec 8.13). Units and trophies
   * do not count. Keep it above the dearest cost of anything that is built.
   */
  mainInventoryLimit: 20_000,
  /** Game time between collections by stores (spec 8.3). */
  autoCollectionIntervalMinutes: 60,
  /**
   * Real hours (spec 5.6). At speed 1, with 12 hours of storage in each
   * building, a player who is away earns 24 hours at most.
   */
  offlineCollectionHours: 12,
  /** Keeps finished units from appearing instantly at the far end of the world (spec 12.2). */
  unitTransferRange: 6,
  maxJobQuantity: 100,
  research: { queueLength: 2 },
  salvage: { refundPercent: 25, yields: { scrap: { min: 100, max: 1000 } } },
  /** Army movement and organisation (spec 12.3 to 12.5). */
  army: {
    baseSpeed: 8,
    sizeCoefficient: 0.05,
    interactionRange: 1,
    maxPerPlayer: 20,
    /** Which terrain stops it (spec 12.8). */
    movement: 'foot',
  },
  /** Battles (spec 13 to 15). */
  battle: {
    engagementRadius: 2,
    roundMinutes: 5,
    damageRate: 0.1,
    defenceScale: 10,
    screen: { frontHealthPerRear: 2, strength: 0.8 },
    flankShare: 0.5,
    minimumDamage: 0.5,
    dugIn: { minutes: 60, takenPercent: 25 },
    stances: {
      assault: { dealtPercent: 25, takenPercent: 25, dugInBreak: 0.5 },
      hold: { dealtPercent: -25, takenPercent: -25, retreatLossFactor: 2 },
    },
    coverRange: 1,
    woundHealMinutes: 360,
    retreatLossPercent: 5,
    flankedRetreat: { percent: 5, flankerPer: 5, screenedFactor: 0.5 },
    truceMinutes: 30,
    trophyMinimumForce: 5,
    luck: { max: 1, vanishesAt: 0.5 },
  },
  /** Attacks on buildings (spec 16). */
  siege: {
    range: 1,
    strikeMinutes: 5,
    damageRate: 0.25,
    lootPercent: 50,
    fortifiedSiegePower: 5,
    fortifiedDamage: 0.25,
    bombardMinutes: 10,
  },
  supply: {
    rounds: 24,
    withoutAmmunition: 0.4,
    withoutFuel: 0.5,
    speedWithoutFuel: 0.5,
    capturedShare: 0.5,
  },
  /** Goods on their way (spec 8.10). Cavalry overtakes them, infantry has to cut them off. */
  convoy: {
    speed: 6,
    /** Which terrain stops it (spec 12.8). */
    movement: 'wheeled',
    /** Game minutes that one that found no way waits, before it turns back. */
    strandedWaitMinutes: 6 * 60,
    maxPerPlayer: 10,
    raidRange: 1,
    plunderPerUnit: 20,
    raidPauseMinutes: 30,
    scheduleMinCapacity: 100_000,
    scheduleMinutes: { min: 60, max: 30 * 24 * 60 },
  },
  /** Twice as far as a warehouse reaches by itself (spec 8.14). */
  storeLinkRange: 10,
  /** The hours are real ones (spec 5.6). */
  trade: { maxOpenOffers: 20, defaultHours: 24, maxHours: 168, orderHours: 168 },
  /** Coins are in accounts, never in stores. Each bank has one more, with its own limit. */
  money: { currency: 'coins', name: 'Coins', defaultLimit: 250_000, raidPercent: 50 },
  /** All real time (spec 5.6, 10.6). */
  market: {
    priceFloor: 0.1,
    stepMinutes: 5,
    maxStepPercent: 0.8,
    pressureHalfLifeHours: 12,
    targetHalfLifeHours: 24,
    trend: { halfLifeHours: 12, strength: 0.06 },
    merchants: { stockShare: 0.5, percentPerHour: 3 },
  },
  /** Nothing is taken until an admin decides that there is too much money (spec 9.8). */
  serverTariffPercent: 0,
  marketTaxPercent: 0.5,
  /** Each project keeps one builder busy. */
  construction: { baseBuilders: 5, repairMinutes: 20 },
  repairCostPercent: 80,
  /** A house fills in five hours, and a starving one empties in five. */
  population: { eats: '#food', growthPerHour: 10, declinePerHour: 10, peoplePerFood: 10 },
} as const satisfies GameConfig;
