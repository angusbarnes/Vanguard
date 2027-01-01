import type { TileBounds } from '@vanguard/shared';

export const overlaps = (a: TileBounds, b: TileBounds): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The tiles that a camera shows, and some around them. May reach beyond the map. */
export function tilesInView(
  cam: { scrollX: number; scrollY: number; zoom: number; width: number; height: number },
  tileSize: number,
  margin: number,
): TileBounds {
  const from = (scroll: number, size: number) =>
    Math.floor((scroll + size / 2 - size / 2 / cam.zoom) / tileSize) - margin;
  const length = (size: number) => Math.ceil(size / cam.zoom / tileSize) + 1 + 2 * margin;
  return {
    x: from(cam.scrollX, cam.width),
    y: from(cam.scrollY, cam.height),
    width: length(cam.width),
    height: length(cam.height),
  };
}
