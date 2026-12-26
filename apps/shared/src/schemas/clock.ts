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

export const updateClockRequestSchema = z
  .object({
    speedMultiplier: z.number().min(0.01).max(MAX_GAME_SPEED).optional(),
    paused: z.boolean().optional(),
  })
  .refine((v) => v.speedMultiplier !== undefined || v.paused !== undefined, {
    message: 'Provide speedMultiplier, paused, or both',
  });

export type ClockState = z.infer<typeof clockStateSchema>;
export type UpdateClockRequest = z.infer<typeof updateClockRequestSchema>;
