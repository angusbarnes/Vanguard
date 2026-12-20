/**
 * Pure camera maths (no Phaser), so it can be unit-tested.
 *
 * Phaser cameras zoom around their centre: the world point at the centre of
 * the viewport is `scroll + viewport / 2` whatever the zoom, and a screen
 * offset `d` from the centre corresponds to `d / zoom` world units.
 */
export interface CameraState {
  scrollX: number;
  scrollY: number;
  zoom: number;
  /** Viewport size in screen pixels. */
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Converts a screen position (relative to the camera viewport) into world coordinates. */
export function screenToWorld(cam: CameraState, screen: Point): Point {
  return {
    x: cam.scrollX + cam.width / 2 + (screen.x - cam.width / 2) / cam.zoom,
    y: cam.scrollY + cam.height / 2 + (screen.y - cam.height / 2) / cam.zoom,
  };
}

/**
 * Returns the scroll that keeps the world point under `screen` fixed while
 * changing zoom to `newZoom` ("zoom towards the cursor").
 */
export function zoomAt(cam: CameraState, screen: Point, newZoom: number): CameraState {
  const anchor = screenToWorld(cam, screen);
  return {
    ...cam,
    zoom: newZoom,
    scrollX: anchor.x - cam.width / 2 - (screen.x - cam.width / 2) / newZoom,
    scrollY: anchor.y - cam.height / 2 - (screen.y - cam.height / 2) / newZoom,
  };
}

/**
 * Keeps the point at the centre of the view inside the world rectangle, so the
 * player can pan to the edge of the map but never lose it entirely.
 */
export function clampToWorld(
  cam: CameraState,
  worldWidth: number,
  worldHeight: number,
): CameraState {
  const centreX = clamp(cam.scrollX + cam.width / 2, 0, worldWidth);
  const centreY = clamp(cam.scrollY + cam.height / 2, 0, worldHeight);
  return { ...cam, scrollX: centreX - cam.width / 2, scrollY: centreY - cam.height / 2 };
}

/** Zoom at which the whole world fits in the viewport (with a small margin). */
export function fitZoom(
  cam: CameraState,
  worldWidth: number,
  worldHeight: number,
  margin = 0.95,
): number {
  return Math.min(cam.width / worldWidth, cam.height / worldHeight) * margin;
}

/** Next zoom level from a fixed ladder (for +/- buttons and keys). */
export function stepZoom(current: number, direction: 1 | -1, levels: readonly number[]): number {
  if (direction > 0)
    return levels.find((z) => z > current * 1.001) ?? levels[levels.length - 1] ?? current;
  return [...levels].reverse().find((z) => z < current * 0.999) ?? levels[0] ?? current;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
