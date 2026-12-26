/** Source of real time. Game rules derive game time from it; they never call Date.now(). */
export interface WallClock {
  now(): Date;
}

export const systemWallClock: WallClock = { now: () => new Date() };
