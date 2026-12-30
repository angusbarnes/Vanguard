import { eq, inArray } from 'drizzle-orm';
import { players, playerSettings, type Transaction } from '@vanguard/db';
import {
  assetName,
  chooseTrophy,
  instanceTransferEntries,
  unitTotal,
  type BattleState,
  type DefinitionRegistry,
  type SideNumber,
} from '@vanguard/game-engine';
import type { TrophyProperties } from '@vanguard/shared';
import { findPlayerAccountId, getSystemAccountId } from '../assets/accounts';
import { createUniqueAsset, postTransaction } from '../assets/ledger';
import { publishToPlayer } from '../realtime/publish';

/**
 * Gives a trophy to every player who still had an army on the winning side when
 * the battle ended (spec 14.7). Allies get one each, of the same kind.
 */
export async function awardTrophies(
  tx: Transaction,
  registry: DefinitionRegistry,
  worldId: string,
  battle: BattleState,
  endedAt: number,
): Promise<void> {
  const { winner } = battle;
  if (winner === null) return;
  const victors = new Set(
    battle.participants
      .filter((p) => p.side === winner && p.status === 'survived')
      .map((p) => p.ownerId),
  );
  const assetId = chooseTrophy(registry, battle.seed);
  const properties: TrophyProperties = {
    battleId: battle.id,
    battleName: battle.name,
    location: battle.location,
    wonAt: new Date(endedAt).toISOString(),
    summary: await summarise(tx, battle, winner),
  };
  const source = await getSystemAccountId(tx, worldId, 'battle');
  for (const playerId of [...victors].sort()) {
    const accountId = await findPlayerAccountId(tx, worldId, playerId);
    if (!accountId) throw new Error(`Player ${playerId} has armies but no account`);
    const instanceId = await createUniqueAsset(tx, assetId, source, properties);
    await postTransaction(tx, {
      worldId,
      type: 'TROPHY',
      actorPlayerId: null,
      reference: { type: 'battle', id: battle.id },
      description: `${assetName(registry, assetId)} for winning "${battle.name}"`,
      gameTime: endedAt,
      entries: instanceTransferEntries(source, accountId, assetId, instanceId),
    });
    await publishToPlayer(tx, playerId, 'player.trophy.awarded', { instanceId });
  }
}

/** "Alice defeated Bob in 12 rounds, with 40 units against 20. They lost 7 and 20." */
async function summarise(tx: Transaction, battle: BattleState, winner: SideNumber) {
  const names = await playerNames(tx, [...new Set(battle.participants.map((p) => p.ownerId))]);
  const side = (won: boolean) => {
    const members = battle.participants.filter((p) => (p.side === winner) === won);
    const total = (key: 'initialUnits' | 'losses') =>
      members.reduce((sum, p) => sum + unitTotal(p[key]), 0).toLocaleString('en');
    return {
      names: joinNames([...new Set(members.map((p) => names.get(p.ownerId) ?? 'somebody'))]),
      units: total('initialUnits'),
      lost: total('losses'),
    };
  };
  const [victors, defeated] = [side(true), side(false)];
  const rounds = `${battle.round} ${battle.round === 1 ? 'round' : 'rounds'}`;
  return (
    `${victors.names} defeated ${defeated.names} in ${rounds}, ` +
    `with ${victors.units} units against ${defeated.units}. ` +
    `They lost ${victors.lost} and ${defeated.lost}.`
  );
}

const joinNames = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');

async function playerNames(tx: Transaction, ids: readonly string[]): Promise<Map<string, string>> {
  const rows = await tx
    .select({
      id: players.id,
      username: players.username,
      displayName: playerSettings.displayName,
    })
    .from(players)
    .leftJoin(playerSettings, eq(playerSettings.playerId, players.id))
    .where(inArray(players.id, [...ids]));
  return new Map(rows.map((r) => [r.id, r.displayName ?? r.username]));
}
