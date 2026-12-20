import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  loginRequestSchema,
  registerRequestSchema,
  SESSION_COOKIE_NAME,
  type AuthResponse,
} from '@vanguard/shared';
import { AppError, parseInput } from '../api/errors';
import type { AppContext } from '../context';
import { authenticatePlayer, registerPlayer } from './accounts';
import {
  createSession,
  resolveSession,
  revokeSession,
  type AuthenticatedSession,
} from './sessions';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the session hook when the request carries a valid session cookie. */
    auth: AuthenticatedSession | null;
  }
}

/**
 * Authentication routes (spec 20.1) plus the request hook that resolves the
 * session cookie on every request. Route handlers that need a logged-in player
 * use `requireAuth(request)`.
 */
export async function authenticationRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (request) => {
    const token = request.cookies[SESSION_COOKIE_NAME];
    request.auth = token ? await resolveSession(db, token) : null;
  });

  const startSession = async (request: FastifyRequest, reply: FastifyReply, playerId: string) => {
    const session = await createSession(db, playerId, {
      userAgent: request.headers['user-agent'],
      ipAddress: request.ip,
    });
    reply.setCookie(SESSION_COOKIE_NAME, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.COOKIE_SECURE,
      path: '/',
      expires: session.expiresAt,
    });
  };

  app.post('/api/auth/register', async (request, reply) => {
    const input = parseInput(registerRequestSchema, request.body);
    const player = await registerPlayer(db, input, config.PASSWORD_SCHEME);
    await startSession(request, reply, player.id);
    request.log.info({ playerId: player.id }, 'Player registered');
    const body: AuthResponse = { player };
    return reply.status(201).send(body);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const input = parseInput(loginRequestSchema, request.body);
    const player = await authenticatePlayer(db, input.username, input.password);
    await startSession(request, reply, player.id);
    const body: AuthResponse = { player };
    return body;
  });

  app.post('/api/auth/logout', async (request, reply) => {
    if (request.auth) {
      await revokeSession(db, request.auth.sessionId);
      ctx.events.emit('session.revoked', request.auth.sessionId);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.status(204).send();
  });

  app.get('/api/auth/me', async (request) => {
    const auth = requireAuth(request);
    const body: AuthResponse = { player: auth.player };
    return body;
  });
}

export function requireAuth(request: FastifyRequest): AuthenticatedSession {
  if (!request.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'You need to log in.');
  }
  return request.auth;
}

export function requireAdmin(request: FastifyRequest): AuthenticatedSession {
  const auth = requireAuth(request);
  if (auth.player.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Administrator access is required.');
  }
  return auth;
}
