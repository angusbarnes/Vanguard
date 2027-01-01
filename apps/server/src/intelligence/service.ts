import { type WorldRow } from '@vanguard/db';
import { asSeenByOthers, splitContents } from '@vanguard/game-engine';
import type { AssetBalances, IntelligenceResponse } from '@vanguard/shared';
import { legOf, loadArmies, withHoldings } from '../armies/records';
import { getBalancesByAccount } from '../assets/accounts';
import { loadBuildings } from '../buildings/records';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { observerOf } from '../visibility/knowledge';
import { readWorld } from '../world/queue';
import { loadConvoys, loadConvoyStates } from '../logistics/convoy-records';

/**
 * What a player's radio towers tell about others at this moment (spec 12.7).
 * Nothing is remembered: whatever leaves their reach is unknown again. Public
 * views stay the same for everybody, so this is asked for separately.
 */
export const gatherIntelligence = (
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<IntelligenceResponse> => readWorld(ctx, () => gather(ctx, world, playerId));

async function gather(
  ctx: GameContext,
  world: WorldRow,
  playerId: string,
): Promise<IntelligenceResponse> {
  const { definitions, db } = ctx;
  const found: IntelligenceResponse = { armies: {}, garrisons: {}, convoys: {} };
  const now = await getGameTime(ctx, db, world.id);
  const observer = await observerOf(definitions, db, { worldId: world.id, playerId, now });

  const armies = await loadArmies(db, { worldId: world.id });
  const seen = armies.filter((a) => observer.army(a, legOf(a)) === 'inside');
  for (const { army, units } of await withHoldings(definitions, db, seen)) {
    found.armies[army.id] = asSeenByOthers(definitions, units);
  }

  const garrisons = (await loadBuildings(db, { worldId: world.id })).filter(
    (b) => definitions.buildings.get(b.buildingType)?.garrison && observer.building(b) === 'inside',
  );
  const contents = await getBalancesByAccount(
    db,
    garrisons.map((b) => b.inventoryAccountId),
  );
  for (const b of garrisons) {
    const inside: AssetBalances = contents.get(b.inventoryAccountId) ?? {};
    found.garrisons[b.id] = asSeenByOthers(definitions, splitContents(definitions, inside).units);
  }

  const convoys = await loadConvoyStates(db, await loadConvoys(db, { worldId: world.id }));
  for (const { id, ownerId, leg, goods } of convoys.values()) {
    if (observer.convoy({ ownerPlayerId: ownerId }, leg) === 'inside') found.convoys[id] = goods;
  }
  return found;
}
