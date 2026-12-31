import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt } from 'drizzle-orm';
import { playerSettings, players, sessions, type DbExecutor } from '@vanguard/db';
import { SESSION_TTL_DAYS, type CurrentPlayer } from '@vanguard/shared';

/**
 * Server-managed sessions (spec 20.1).
 *
 * The browser holds an opaque random token in an httpOnly cookie. The database
 * stores only SHA-256(token) as the session id. Expiry slides forward with use,
 * but at most once per SESSION_TOUCH_INTERVAL to avoid a write on every request.
 *
 * Session times are wall-clock times: they are account infrastructure, not
 * game rules, so the game clock does not apply.
 */

const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export interface AuthenticatedSession {
  sessionId: string;
  player: CurrentPlayer;
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(
  db: DbExecutor,
  playerId: string,
  meta: { userAgent?: string | undefined; ipAddress?: string | undefined } = {},
  now: Date = new Date(),
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const sessionId = hashSessionToken(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    id: sessionId,
    playerId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
    userAgent: meta.userAgent ?? null,
    ipAddress: meta.ipAddress ?? null,
  });
  return { token, sessionId, expiresAt };
}

/**
 * Resolves a session token to its active player, or null if the token is
 * unknown, expired, or belongs to a suspended player.
 */
export async function resolveSession(
  db: DbExecutor,
  token: string,
  now: Date = new Date(),
): Promise<AuthenticatedSession | null> {
  const sessionId = hashSessionToken(token);
  const [row] = await db
    .select({
      lastSeenAt: sessions.lastSeenAt,
      playerId: players.id,
      username: players.username,
      role: players.role,
      status: players.status,
      displayName: playerSettings.displayName,
      colour: players.colour,
    })
    .from(sessions)
    .innerJoin(players, eq(players.id, sessions.playerId))
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!row || row.status !== 'active') return null;

  if (now.getTime() - row.lastSeenAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
    await db
      .update(sessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) })
      .where(eq(sessions.id, sessionId));
  }

  return {
    sessionId,
    player: {
      id: row.playerId,
      username: row.username,
      displayName: row.displayName ?? row.username,
      colour: row.colour,
      role: row.role,
    },
  };
}

export async function revokeSession(db: DbExecutor, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function revokeAllSessionsForPlayer(db: DbExecutor, playerId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.playerId, playerId));
}

/** Deletes expired sessions. Returns the number removed. Run periodically by the worker. */
export async function purgeExpiredSessions(
  db: DbExecutor,
  now: Date = new Date(),
): Promise<number> {
  const removed = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  return removed.length;
}
