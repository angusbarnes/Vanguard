import { randomInt } from 'node:crypto';

/** Sources of chance, in a module of its own so that tests can choose them. */

export const newBattleSeed = (): number => randomInt(2 ** 32);

export const newMarketSeed = (): number => randomInt(2 ** 32);

export const newNameSeed = (): number => randomInt(2 ** 32);
