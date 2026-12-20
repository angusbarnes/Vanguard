/**
 * @vanguard/game-engine
 *
 * All game rules and calculations live here (spec 3.3). This package must not
 * import Phaser, React, Fastify, Socket.IO or database code: rules receive
 * plain data (including the current game time) and return plain data.
 *
 * Planned modules, added milestone by milestone:
 * clock, events, economy, assets, buildings, research, manufacturing,
 * military, combat, territory, world.
 */
export * from './definitions/registry';
export * from './definitions/defaults';
export * from './world/map';
export * from './world/random';
export * from './world/generation';
export * from './world/tiled';
