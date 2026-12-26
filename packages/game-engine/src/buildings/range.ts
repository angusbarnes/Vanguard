export interface TilePosition {
  x: number;
  y: number;
}

/** Whether two tiles' centres are within `radius` tiles of each other (a circle, inclusive). */
export function isWithinRadius(a: TilePosition, b: TilePosition, radius: number): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy <= radius * radius;
}

/** Whether two tiles are the same or neighbours up to `range` steps away, diagonals included. */
export function isWithinSteps(a: TilePosition, b: TilePosition, range: number): boolean {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= range;
}
