import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@vanguard/shared';
import type { AppContext } from '../context';

export async function healthRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/api/health', async (request, reply) => {
    let database: HealthResponse['database'] = 'ok';
    try {
      await ctx.db.execute(sql`select 1`);
    } catch (error) {
      request.log.warn({ err: error }, 'Health check: database unavailable');
      database = 'unavailable';
    }
    const body: HealthResponse = { status: 'ok', database };
    return reply.status(database === 'ok' ? 200 : 503).send(body);
  });
}
