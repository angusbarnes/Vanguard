import { eq, sql } from 'drizzle-orm';
import { playerSettings, players, type Database } from '@vanguard/db';
import type { CurrentPlayer, PlayerRole } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { isUniqueViolation } from '../api/db-errors';
import { encodePassword, verifyPassword, type PasswordScheme } from './passwords';

export interface RegisterPlayerInput {
  username: string;
  password: string;
  role?: PlayerRole;
}

/**
 * Creates a player and their settings row atomically, with the lowest colour
 * number that nobody has. Username uniqueness is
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
      // One registration at a time, so that two players never choose the same colour.
      await tx.execute(sql`lock table ${players} in share row exclusive mode`);
      const taken = new Set((await tx.select({ n: players.colour }).from(players)).map((p) => p.n));
      let colour = 1;
      while (taken.has(colour)) colour++;
      const [player] = await tx
        .insert(players)
        .values({ username: input.username, passwordHash, role, colour })
        .returning({ id: players.id, username: players.username, role: players.role });
      if (!player) throw new Error('Player insert returned no row');

      await tx.insert(playerSettings).values({ playerId: player.id, displayName: player.username });

      return {
        id: player.id,
        username: player.username,
        displayName: player.username,
        colour,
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
      colour: players.colour,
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
    colour: row.colour,
    role: row.role,
  };
}
