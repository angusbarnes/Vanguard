/**
 * @vanguard/game-engine
 *
 * All game rules and calculations live here (spec 3.3). This package must not
 * import Phaser, React, Fastify, Socket.IO or database code: rules receive
 * plain data (including the current game time) and return plain data.
 */
export * from './definitions/registry';
export * from './definitions/defaults';
export * from './clock/game-clock';
export * from './clock/timeline';
export * from './assets/definitions';
export * from './assets/journal';
export * from './economy/production';
export * from './economy/income';
export * from './economy/needs';
export * from './economy/collection';
export * from './economy/recipes';
export * from './economy/storage';
export * from './economy/market';
export * from './economy/banking';
export * from './economy/population';
export * from './economy/exhibits';
export * from './economy/upkeep';
export * from './research/research';
export * from './military/movement';
export * from './military/encounters';
export * from './trade/rules';
export * from './trade/route';
export * from './trade/orders';
export * from './military/combat';
export * from './military/duel';
export * from './military/supply';
export * from './military/fate';
export * from './military/forces';
export * from './military/names';
export * from './military/simulation';
export * from './military/fire';
export * from './military/convoys';
export * from './military/recovery';
export * from './economy/logistics';
export * from './economy/recycling';
export * from './military/sight';
export * from './buildings/placement';
export * from './buildings/range';
export * from './buildings/auras';
export * from './buildings/damage';
export * from './buildings/projects';
export * from './buildings/requirements';
export * from './buildings/costs';
export * from './buildings/salvage';
export * from './world/map';
export * from './world/router';
export * from './world/tile-search';
export * from './world/random';
export * from './world/generation';
export * from './world/tiled';
export * from './world/territory';
