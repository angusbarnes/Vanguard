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
 * Two fingers move from `from` to `to`: the map follows them, so what was
 * between them stays between them, and zooms by how far they spread.
 */
export function pinch(
  cam: CameraState,
  from: readonly [Point, Point],
  to: readonly [Point, Point],
  limits: { min: number; max: number },
): CameraState {
  const spread = ([a, b]: readonly [Point, Point]) => Math.hypot(a.x - b.x, a.y - b.y);
  const middle = ([a, b]: readonly [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const [before, after] = [middle(from), middle(to)];
  // Fingers that touch have no usable distance.
  const factor = spread(to) / Math.max(1, spread(from));
  const zoomed = zoomAt(cam, before, clamp(cam.zoom * factor, limits.min, limits.max));
  return {
    ...zoomed,
    scrollX: zoomed.scrollX - (after.x - before.x) / zoomed.zoom,
    scrollY: zoomed.scrollY - (after.y - before.y) / zoomed.zoom,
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

/** The part of the viewport that no panel covers. */
export interface FreeArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * What is left of the viewport inside the insets. Panels that leave (almost)
 * nothing are ignored in that direction.
 */
export function freeArea(
  cam: Pick<CameraState, 'width' | 'height'>,
  insets: { top: number; right: number; bottom: number; left: number },
  minimum = 80,
): FreeArea {
  const wide = cam.width - insets.left - insets.right >= minimum;
  const high = cam.height - insets.top - insets.bottom >= minimum;
  return {
    left: wide ? insets.left : 0,
    right: cam.width - (wide ? insets.right : 0),
    top: high ? insets.top : 0,
    bottom: cam.height - (high ? insets.bottom : 0),
  };
}

/** Scrolls so that a world point is in the middle of the free area. */
export function centreIn(cam: CameraState, world: Point, area: FreeArea): CameraState {
  const dx = (area.left + area.right - cam.width) / 2 / cam.zoom;
  const dy = (area.top + area.bottom - cam.height) / 2 / cam.zoom;
  return {
    ...cam,
    scrollX: world.x - dx - cam.width / 2,
    scrollY: world.y - dy - cam.height / 2,
  };
}

/** Whether a world point is on screen, clear of the panels and at least `margin` px from their edge. */
export function isInArea(cam: CameraState, world: Point, area: FreeArea, margin = 0): boolean {
  const x = cam.width / 2 + (world.x - cam.scrollX - cam.width / 2) * cam.zoom;
  const y = cam.height / 2 + (world.y - cam.scrollY - cam.height / 2) * cam.zoom;
  return (
    x >= area.left + margin &&
    x <= area.right - margin &&
    y >= area.top + margin &&
    y <= area.bottom - margin
  );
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
