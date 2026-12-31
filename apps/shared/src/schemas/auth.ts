import { z } from 'zod';

/**
 * Request/response schemas for the authentication API (spec 20.1).
 * Shared so the client can validate forms with exactly the rules the server enforces.
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 24;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH, `Username must be at least ${USERNAME_MIN_LENGTH} characters`)
  .max(USERNAME_MAX_LENGTH, `Username must be at most ${USERNAME_MAX_LENGTH} characters`)
  .regex(/^[A-Za-z0-9_]+$/, 'Username may only contain letters, numbers and underscores');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`);

export const registerRequestSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export const loginRequestSchema = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

export const playerRoleSchema = z.enum(['player', 'admin']);
export const playerStatusSchema = z.enum(['active', 'suspended']);

/** The number of a player's colour, from 1. Every player has a different one. */
export const playerColourSchema = z.number().int().positive();

/** The authenticated player's own account, as returned by /api/auth/me. */
export const currentPlayerSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  displayName: z.string(),
  colour: playerColourSchema,
  role: playerRoleSchema,
});

export const authResponseSchema = z.object({
  player: currentPlayerSchema,
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type PlayerRole = z.infer<typeof playerRoleSchema>;
export type PlayerStatus = z.infer<typeof playerStatusSchema>;
export type CurrentPlayer = z.infer<typeof currentPlayerSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
