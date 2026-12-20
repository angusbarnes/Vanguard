import { eq, sql } from 'drizzle-orm';
import { playerSettings, players, type Database } from '@vanguard/db';
import type { CurrentPlayer, PlayerRole } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { encodePassword, verifyPassword, type PasswordScheme } from './passwords';

/** Postgres error code for unique constraint violations. */
const UNIQUE_VIOLATION = '23505';

export interface RegisterPlayerInput {
  username: string;
  password: string;
  role?: PlayerRole;
}

/**
 * Creates a player and their settings row atomically. Username uniqueness is
 * enforced by a case-insensitive unique index, so concurrent registrations of
 * the same name cannot both succeed.
 */
export async function registerPlayer(
  db: Database,
  input: RegisterPlayerInput,
  scheme: PasswordScheme,
): Promise<CurrentPlayer> {
  const passwordHash = await encodePassword(input.password, scheme);
  const role = input.role ?? 'player';

  try {
    return await db.transaction(async (tx) => {
      const [player] = await tx
        .insert(players)
        .values({ username: input.username, passwordHash, role })
        .returning({ id: players.id, username: players.username, role: players.role });
      if (!player) throw new Error('Player insert returned no row');

      await tx.insert(playerSettings).values({ playerId: player.id, displayName: player.username });

      return {
        id: player.id,
        username: player.username,
        displayName: player.username,
        role: player.role,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, 'USERNAME_TAKEN', 'That username is already taken.', {
        username: 'That username is already taken.',
      });
    }
    throw error;
  }
}

/**
 * Checks credentials and records the login. Uses one generic error for unknown
 * usernames and wrong passwords so usernames cannot be probed.
 */
export async function authenticatePlayer(
  db: Database,
  username: string,
  password: string,
  now: Date = new Date(),
): Promise<CurrentPlayer> {
  const [row] = await db
    .select({
      id: players.id,
      username: players.username,
      passwordHash: players.passwordHash,
      role: players.role,
      status: players.status,
      displayName: playerSettings.displayName,
    })
    .from(players)
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(eq(sql`lower(${players.username})`, username.toLowerCase()))
    .limit(1);

  if (!row || !(await verifyPassword(password, row.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect username or password.');
  }
  if (row.status !== 'active') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
  }

  await db.update(players).set({ lastLoginAt: now }).where(eq(players.id, row.id));

  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName ?? row.username,
    role: row.role,
  };
}

function isUniqueViolation(error: unknown): boolean {
  // Drizzle wraps driver errors; the postgres-js error is on `cause`.
  for (let e: unknown = error; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
  }
  return false;
}
