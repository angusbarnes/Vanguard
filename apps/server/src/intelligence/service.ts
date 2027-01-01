import { type WorldRow } from '@vanguard/db';
import {
  asSeenByOthers,
  canSee,
  positionAt,
  splitContents,
  tileCentre,
  type MapPoint,
  type Revealed,
} from '@vanguard/game-engine';
import type { AssetBalances, IntelligenceResponse } from '@vanguard/shared';
import { legOf, loadArmies, withHoldings } from '../armies/records';
import { getBalancesByAccount } from '../assets/accounts';
import { loadBuildings, siteOf } from '../buildings/records';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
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
  const standing = await loadBuildings(db, { worldId: world.id });
  const own = standing.filter((b) => b.ownerPlayerId === playerId).map(siteOf);
  const sees = (what: Revealed, point: MapPoint) => canSee(definitions, own, what, point, now);
  if (!own.some((b) => definitions.buildings.get(b.type)?.reveals)) return found;

  const foreign = (await loadArmies(db, { worldId: world.id })).filter(
    (a) => a.ownerPlayerId !== playerId,
  );
  const seen = foreign.filter((a) => sees('armies', positionAt(legOf(a), now)));
  for (const { army, units } of await withHoldings(definitions, db, seen)) {
    found.armies[army.id] = asSeenByOthers(definitions, units);
  }

  const garrisons = standing.filter(
    (b) =>
      b.ownerPlayerId !== playerId &&
      definitions.buildings.get(b.buildingType)?.garrison &&
      sees('garrisons', tileCentre({ x: b.tileX, y: b.tileY })),
  );
  const contents = await getBalancesByAccount(
    db,
    garrisons.map((b) => b.inventoryAccountId),
  );
  for (const b of garrisons) {
    const inside: AssetBalances = contents.get(b.inventoryAccountId) ?? {};
    found.garrisons[b.id] = asSeenByOthers(definitions, splitContents(definitions, inside).units);
  }

  const others = (await loadConvoys(db, { worldId: world.id })).filter(
    (c) => c.ownerPlayerId !== playerId,
  );
  for (const convoy of (await loadConvoyStates(db, others)).values()) {
    if (sees('cargo', positionAt(convoy.leg, now))) found.convoys[convoy.id] = convoy.goods;
  }
  return found;
}
