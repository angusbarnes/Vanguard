import { eq } from 'drizzle-orm';
import { buildings, type Transaction } from '@vanguard/db';
import { drawFrom, MINUTE_MS, needName } from '@vanguard/game-engine';
import { remember } from '../world/memory';
import { findPlayerAccountId, getBalances, getSystemAccountId } from '../assets/accounts';
import { postTransaction } from '../assets/ledger';
import type { GameContext } from '../context';
import { payFrom, suppliesFor } from '../logistics/sources';
import { publishToPlayer } from '../realtime/publish';
import { buildingName } from './construction';
import { settleBuildings } from './jobs';
import { loadBuildings, statusAt } from './records';
import { closeSurroundings } from './surroundings';

/**
 * Feeds the buildings that need something every game hour (spec 7.6). Each pays
 * for the hour to come. One that gets nothing stops when the last hour is over,
 * and starts again at the first run that finds what it needs.
 */
export async function payUpkeep(
  ctx: GameContext,
  tx: Transaction,
  worldId: string,
  /** Game time, ms. */
  now: number,
): Promise<void> {
  const { definitions } = ctx;
  const needs = (type: string) => definitions.buildings.get(type)?.upkeep;
  const standing = await loadBuildings(tx, { worldId });
  const hungry = standing.filter(
    (b) => needs(b.buildingType) && statusAt(b, now) === 'active' && b.damagedAt === null,
  );
  for (const { id } of hungry) {
    const locked = await loadBuildings(tx, { id });
    const [building] = await settleBuildings(ctx, tx, locked, now);
    const upkeep = building && needs(building.buildingType);
    if (!upkeep) continue;
    const { ownerPlayerId, suppliedFrom, suppliedUntil } = building;
    const place = `${buildingName(ctx, building)} at (${building.tileX}, ${building.tileY})`;
    // Somebody who has just been supplied goes on without a gap.
    const goesOn =
      suppliedFrom !== null && suppliedUntil !== null && suppliedUntil.getTime() >= now;

    const sources = await suppliesFor(definitions, tx, building, now, upkeep);
    const [missing] = Object.keys(drawFrom(definitions, upkeep, sources).missing);
    if (missing) {
      if (goesOn) {
        await publishToPlayer(tx, ownerPlayerId, 'player.notification', {
          message: `The ${place} has stopped: no ${needName(definitions, missing).toLowerCase()} is left.`,
        });
        await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', { buildingId: id });
      }
      continue;
    }
    await postTransaction(tx, {
      worldId,
      type: 'CONSUMPTION',
      actorPlayerId: null,
      reference: { type: 'building', id },
      description: `Used up by the ${place}`,
      gameTime: now,
      entries: payFrom(
        definitions,
        sources,
        upkeep,
        await getSystemAccountId(tx, worldId, 'consumption'),
      ),
    });
    if (!goesOn) await closeSurroundings(ctx, tx, building, now);
    const interval = definitions.config.autoCollectionIntervalMinutes * MINUTE_MS;
    await remember(
      tx,
      buildings,
      tx
        .update(buildings)
        .set({
          suppliedFrom: goesOn ? suppliedFrom : new Date(now),
          suppliedUntil: new Date(now + interval),
        })
        .where(eq(buildings.id, id))
        .returning(),
    );
    const accountId = await findPlayerAccountId(tx, worldId, ownerPlayerId);
    if (accountId) {
      const balances = await getBalances(tx, accountId);
      await publishToPlayer(tx, ownerPlayerId, 'player.assets.changed', { balances });
    }
    await publishToPlayer(tx, ownerPlayerId, 'player.building.changed', { buildingId: id });
  }
}
