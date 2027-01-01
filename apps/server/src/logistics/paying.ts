import type { WorldRow } from '@vanguard/db';
import {
  AUTOMATIC,
  MAIN_INVENTORY,
  type GoodsSource,
  type GoodsSourceChoice,
} from '@vanguard/shared';
import { AppError } from '../api/errors';
import { ensurePlayerAccount } from '../assets/accounts';
import { savePayingChoice } from '../assets/paying';
import { runInWorld } from '../battles/military';
import type { GameContext } from '../context';
import { publishToPlayer } from '../realtime/publish';
import { loadWarehouses } from './sources';

/** From now on, the goods for construction, repairs and research come from here (spec 8.8). */
export async function chooseGoodsSource(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
  goodsFrom: GoodsSource,
): Promise<GoodsSourceChoice> {
  const mainAccountId = await ensurePlayerAccount(ctx, world, playerId);
  return runInWorld(ctx, world.id, async (tx, now) => {
    const accountOf = async (buildingId: string) => {
      const warehouses = await loadWarehouses(ctx.definitions, tx, world.id, playerId, now);
      const store = warehouses.find((w) => w.id === buildingId);
      if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'You have no such warehouse.');
      return store.inventoryAccountId;
    };
    const goodsAccountId =
      goodsFrom === AUTOMATIC
        ? null
        : goodsFrom === MAIN_INVENTORY
          ? mainAccountId
          : await accountOf(goodsFrom);
    await savePayingChoice(tx, world.id, playerId, { goodsAccountId });
    await publishToPlayer(tx, playerId, 'player.store.chosen', { goodsFrom });
    return { goodsFrom };
  });
}
