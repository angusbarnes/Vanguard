import type * as Phaser from 'phaser';
import type { MapPoint } from '@vanguard/game-engine';

/**
 * A dashed line to a target that is being chosen, with a reticle that a finger
 * does not cover. In world pixels; it looks the same at every zoom.
 */
export function drawAim(
  g: Phaser.GameObjects.Graphics,
  zoom: number,
  from: MapPoint,
  end: MapPoint,
  colour: number,
): void {
  const length = Math.hypot(end.x - from.x, end.y - from.y);
  const dash = 9 / zoom;
  const at = (d: number) => {
    const f = length === 0 ? 0 : Math.min(1, d / length);
    return [from.x + (end.x - from.x) * f, from.y + (end.y - from.y) * f] as const;
  };
  g.lineStyle(3 / zoom, colour, 0.95);
  for (let d = 0; d < length; d += dash * 2) g.lineBetween(...at(d), ...at(d + dash));
  const r = 13 / zoom;
  g.strokeCircle(end.x, end.y, r);
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    g.lineBetween(
      end.x + dx * r * 0.6,
      end.y + dy * r * 0.6,
      end.x + dx * r * 1.6,
      end.y + dy * r * 1.6,
    );
  }
}
