import { describe, expect, it } from 'vitest';
import {
  clampToWorld,
  fitZoom,
  screenToWorld,
  stepZoom,
  zoomAt,
  type CameraState,
} from './cameraMath';

const cam: CameraState = { scrollX: 100, scrollY: 50, zoom: 1, width: 800, height: 600 };

describe('camera maths', () => {
  it('maps the viewport centre to scroll + half the viewport at any zoom', () => {
    expect(screenToWorld(cam, { x: 400, y: 300 })).toEqual({ x: 500, y: 350 });
    expect(screenToWorld({ ...cam, zoom: 2 }, { x: 400, y: 300 })).toEqual({ x: 500, y: 350 });
  });

  it('scales screen offsets by zoom', () => {
    expect(screenToWorld({ ...cam, zoom: 2 }, { x: 0, y: 0 })).toEqual({ x: 300, y: 200 });
    expect(screenToWorld({ ...cam, zoom: 0.5 }, { x: 0, y: 0 })).toEqual({ x: -300, y: -250 });
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const cursor = { x: 123, y: 456 };
    const before = screenToWorld(cam, cursor);
    const after = zoomAt(cam, cursor, 2.5);
    expect(after.zoom).toBe(2.5);
    const moved = screenToWorld(after, cursor);
    expect(moved.x).toBeCloseTo(before.x, 9);
    expect(moved.y).toBeCloseTo(before.y, 9);
  });

  it('clamps the view centre to the world', () => {
    const far = clampToWorld({ ...cam, scrollX: 5000, scrollY: -5000 }, 2048, 2048);
    expect(far.scrollX + far.width / 2).toBe(2048);
    expect(far.scrollY + far.height / 2).toBe(0);
    expect(clampToWorld(cam, 2048, 2048)).toEqual(cam);
  });

  it('computes a zoom that fits the whole world', () => {
    expect(fitZoom(cam, 2048, 2048, 1)).toBeCloseTo(600 / 2048);
  });

  it('steps through zoom levels', () => {
    const levels = [0.25, 0.5, 1, 2];
    expect(stepZoom(1, 1, levels)).toBe(2);
    expect(stepZoom(0.7, 1, levels)).toBe(1);
    expect(stepZoom(0.7, -1, levels)).toBe(0.5);
    expect(stepZoom(2, 1, levels)).toBe(2);
    expect(stepZoom(0.25, -1, levels)).toBe(0.25);
  });
});
