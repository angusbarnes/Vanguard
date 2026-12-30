import { randomInt } from 'node:crypto';

/** The seed of a new battle. A module of its own so that tests can choose it. */
export const newBattleSeed = (): number => randomInt(2 ** 32);
