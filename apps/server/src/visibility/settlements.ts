import type { DefinitionRegistry } from '@vanguard/game-engine';
import { SETTLEMENT_BLOCK_SIZE, type SettlementBlock, type SettlementPart } from '@vanguard/shared';
import { statusAt, type BuildingRecord } from '../buildings/records';

/**
 * The world from far away (spec 17.2): who has how many buildings in each small
 * square of the map. The client joins these into settlements, depending on how
 * far away it is.
 */

export const blockOf = ({ tileX, tileY }: { tileX: number; tileY: number }) => ({
  x: Math.floor(tileX / SETTLEMENT_BLOCK_SIZE),
  y: Math.floor(tileY / SETTLEMENT_BLOCK_SIZE),
});
export const blockKey = ({ x, y }: { x: number; y: number }) => `${x},${y}`;

export function settlementBlocks(
  definitions: DefinitionRegistry,
  /** Standing ones. */
  buildings: Iterable<BuildingRecord>,
  now: number,
): SettlementBlock[] {
  const blocks = new Map<string, { x: number; y: number; owners: Map<string, BuildingRecord[]> }>();
  for (const b of buildings) {
    const at = blockOf(b);
    const key = blockKey(at);
    const block = blocks.get(key) ?? { ...at, owners: new Map<string, BuildingRecord[]>() };
    blocks.set(key, block);
    const own = block.owners.get(b.ownerPlayerId);
    if (own) own.push(b);
    else block.owners.set(b.ownerPlayerId, [b]);
  }
  return [...blocks.values()].map(({ x, y, owners }) => ({
    x,
    y,
    parts: [...owners.values()].map((own) => summarise(definitions, own, now)),
  }));
}

function summarise(
  definitions: DefinitionRegistry,
  buildings: readonly BuildingRecord[],
  now: number,
): SettlementPart {
  const [first] = buildings as [BuildingRecord];
  const capital = buildings.find(
    (b) => definitions.buildings.get(b.buildingType)?.effects && statusAt(b, now) === 'active',
  );
  const mean = (of: (b: BuildingRecord) => number) =>
    Math.round((buildings.reduce((sum, b) => sum + of(b), 0) / buildings.length) * 10) / 10;
  return {
    ownerId: first.ownerPlayerId,
    colour: first.ownerColour,
    count: buildings.length,
    x: capital?.tileX ?? mean((b) => b.tileX),
    y: capital?.tileY ?? mean((b) => b.tileY),
    ...(capital && { capital: { name: capital.name } }),
    ...(buildings.some((b) => b.damagedAt) && { damaged: true as const }),
  };
}
