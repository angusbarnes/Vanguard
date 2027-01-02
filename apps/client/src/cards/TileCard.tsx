import { useMemo } from 'react';
import { AssetIcon } from '../components/Assets';
import { PlayerMark } from '../components/PlayerName';
import { formatTile } from '../game/armies';
import type { TileCoordinate } from '../game/bridge';
import {
  CONSTRUCTION_POLICY_LABEL,
  definitions,
  terrainDefinition,
  terrainName,
} from '../game/definitions';
import { nextCost, placementChecker, refusalOf } from '../game/placement';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useKnownTile } from '../state/useWorld';
import { Card } from '../ui/Card';
import { Action, Group } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Slot } from '../ui/Slot';
import { ArmiesHere, Deposits } from './SelectionCard';

/** A tile without a building: what is there, and what could be built. */
export function TileCard({ tile }: { tile: TileCoordinate }) {
  const { game, world, playerId } = usePlay();
  const { compact, deselect, open, startPlacing } = useUi();
  const { worldBuildings, claims, land, ownBuildings, research } = game;
  const known = useKnownTile(tile);
  const terrainId = world.terrainAt(tile.x, tile.y) ?? '';
  const policy = terrainDefinition(terrainId)?.constructionPolicy;
  const deposits = world.depositsAt(tile.x, tile.y);

  const possible = useMemo(() => {
    if (!known) return [];
    const situation = { world, worldBuildings, land, ownBuildings, playerId };
    return [...definitions.buildings.values()].filter(
      (d) =>
        refusalOf(d, { claims, ownBuildings, research }) === null &&
        placementChecker(d, situation)(tile).refusal === null,
    );
  }, [known, world, worldBuildings, claims, land, ownBuildings, research, playerId, tile]);
  const landOwner = land.ownerAt(tile);
  const canPay = (id: string) => {
    if (game.freeConstructions.includes(id)) return true;
    const definition = definitions.buildings.get(id);
    if (!definition) return false;
    return Object.entries(nextCost(definition, ownBuildings)).every(
      ([good, n]) => (game.purse[good] ?? 0) >= n,
    );
  };

  return (
    <Card
      label="Selected tile"
      compact={compact}
      picture={
        deposits[0] ? <AssetIcon id={deposits[0].resourceId} size={32} /> : <Icon name="target" />
      }
      title={`${terrainId ? terrainName(terrainId) : 'Loading'} ${formatTile(tile)}`}
      subtitle={policy && CONSTRUCTION_POLICY_LABEL[policy]}
      onClose={deselect}
      actions={
        policy &&
        policy !== 'none' && (
          <Action icon="build" label="All buildings" onClick={() => open('build')} />
        )
      }
    >
      {landOwner && (
        <p>
          {landOwner.id === playerId ? (
            'Your land'
          ) : (
            <>
              Land of <PlayerMark colour={landOwner.colour} />
              {landOwner.name}
            </>
          )}
        </p>
      )}
      <ArmiesHere tile={tile} />
      <Deposits tile={tile} />
      {possible.length > 0 && (
        <Group title="Build here">
          <div className="slot-grid">
            {possible.map((d) => (
              <Slot
                key={d.id}
                id={d.id}
                name={d.name}
                empty={!canPay(d.id)}
                hint={d.description}
                onClick={() => startPlacing(d.id, tile)}
              />
            ))}
          </div>
        </Group>
      )}
    </Card>
  );
}
