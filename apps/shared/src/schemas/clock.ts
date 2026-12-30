import { z } from 'zod';

/** Upper limit for the game speed; a safety rail, not a balance value. */
export const MAX_GAME_SPEED = 3600;

/** A reading of the world's game clock (spec 5.3). Timestamps are ISO 8601. */
export const clockStateSchema = z.object({
  gameTime: z.string(),
  speedMultiplier: z.number(),
  paused: z.boolean(),
  /** Server wall-clock time at which this reading was taken. */
  serverRealTime: z.string(),
});

/** All that is needed to tell when something happened in the real world (spec 5.5). ISO 8601. */
export const clockTimelineSchema = z.object({
  /** Real and game time at the start of the world and at each change of the clock, in order. */
  points: z.array(z.object({ realTime: z.string(), gameTime: z.string() })).min(1),
  speedMultiplier: z.number(),
});

export const updateClockRequestSchema = z
  .object({
    speedMultiplier: z.number().min(0.01).max(MAX_GAME_SPEED).optional(),
    paused: z.boolean().optional(),
  })
  .refine((v) => v.speedMultiplier !== undefined || v.paused !== undefined, {
    message: 'Provide speedMultiplier, paused, or both',
  });

export type ClockState = z.infer<typeof clockStateSchema>;
export type ClockTimeline = z.infer<typeof clockTimelineSchema>;
export type UpdateClockRequest = z.infer<typeof updateClockRequestSchema>;
