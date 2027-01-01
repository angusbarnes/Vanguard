import type { FastifyInstance } from 'fastify';
import {
  bankTransferRequestSchema,
  choosePayingAccountRequestSchema,
  type BankResponse,
} from '@vanguard/shared';
import { parseInput } from '../api/errors';
import { requireAuth } from '../authentication/routes';
import type { AppContext } from '../context';
import { getWorldByKey } from '../world/service';
import { choosePayingAccount, getBank, transferMoney } from './service';

/** Money and accounts (spec 20.12). Players only ever see their own. */
export async function bankRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const currentWorld = () => getWorldByKey(ctx.db, ctx.config.WORLD_KEY);

  app.get('/api/bank', async (request): Promise<BankResponse> => {
    const { player } = requireAuth(request);
    return getBank(ctx, await currentWorld(), player.id);
  });

  app.put('/api/bank/paying', async (request): Promise<BankResponse> => {
    const { player } = requireAuth(request);
    const { accountId } = parseInput(choosePayingAccountRequestSchema, request.body);
    return choosePayingAccount(ctx, await currentWorld(), player.id, accountId);
  });

  app.post('/api/bank/transfers', async (request): Promise<BankResponse> => {
    const { player } = requireAuth(request);
    const transfer = parseInput(bankTransferRequestSchema, request.body);
    return transferMoney(ctx, await currentWorld(), player.id, transfer);
  });
}
