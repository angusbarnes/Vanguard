import type { MapBuilding } from './bridge';

/** Buildings of one player that stand close together, drawn as one symbol from far away. */
export interface BuildingCluster {
  ownerId: string;
  own: boolean;
  /** As 0xRRGGBB. */
  colour: number;
  count: number;
  /** In tiles: its first capital, or else the middle of it. */
  x: number;
  y: number;
  /** Of that capital. Null if there is none, or it has no name. */
  name: string | null;
  hasCapital: boolean;
  /** Whether something in it is damaged. */
  damaged: boolean;
}

type Clustered = Pick<
  MapBuilding,
  'id' | 'x' | 'y' | 'ownerId' | 'own' | 'colour' | 'name' | 'radius' | 'health'
>;

/**
 * Groups buildings: two of one player belong together if they are at most
 * `reach` tiles apart, directly or through others between them. Looks only at the
 * cells around each building, so it stays fast with thousands of them.
 */
export function clusterBuildings(
  buildings: readonly Clustered[],
  reach: number,
): BuildingCluster[] {
  const cells = new Map<string, Clustered[]>();
  const cellOf = (b: Clustered) => [Math.floor(b.x / reach), Math.floor(b.y / reach)] as const;
  for (const b of buildings) {
    const key = `${b.ownerId}/${cellOf(b).join()}`;
    const cell = cells.get(key);
    if (cell) cell.push(b);
    else cells.set(key, [b]);
  }
  const seen = new Set<Clustered>();
  const clusters: BuildingCluster[] = [];
  for (const first of buildings) {
    if (seen.has(first)) continue;
    seen.add(first);
    const members = [first];
    for (const b of members) {
      const [cx, cy] = cellOf(b);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const other of cells.get(`${b.ownerId}/${cx + dx},${cy + dy}`) ?? []) {
            if (seen.has(other) || Math.hypot(other.x - b.x, other.y - b.y) > reach) continue;
            seen.add(other);
            members.push(other); // Also walked through by the loop above.
          }
        }
      }
    }
    clusters.push(describe(members));
  }
  return clusters;
}

function describe(members: readonly Clustered[]): BuildingCluster {
  const { ownerId, own, colour } = members[0]!;
  const [capital] = members.filter((b) => b.radius !== null).sort((a, b) => (a.id < b.id ? -1 : 1));
  const mean = (of: (b: Clustered) => number) =>
    members.reduce((sum, b) => sum + of(b), 0) / members.length;
  return {
    ownerId,
    own,
    colour,
    count: members.length,
    x: (capital?.x ?? mean((b) => b.x)) + 0.5,
    y: (capital?.y ?? mean((b) => b.y)) + 0.5,
    name: capital?.name ?? null,
    hasCapital: capital !== undefined,
    damaged: members.some((b) => b.health < 1),
  };
}
