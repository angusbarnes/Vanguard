import { describe, expect, it } from 'vitest';
import {
  centreIn,
  clampToWorld,
  fitZoom,
  freeArea,
  isInArea,
  pinch,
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

  it('pinches around what is between the fingers, and follows them', () => {
    const limits = { min: 0.25, max: 3 };
    const from = [
      { x: 100, y: 200 },
      { x: 200, y: 200 },
    ] as const;
    const to = [
      { x: 130, y: 220 },
      { x: 330, y: 220 },
    ] as const;
    const after = pinch(cam, from, to, limits);
    expect(after.zoom).toBeCloseTo(2, 9);
    const before = screenToWorld(cam, { x: 150, y: 200 });
    const moved = screenToWorld(after, { x: 230, y: 220 });
    expect(moved.x).toBeCloseTo(before.x, 9);
    expect(moved.y).toBeCloseTo(before.y, 9);
    expect(pinch(cam, to, from, { min: 0.8, max: 3 }).zoom).toBe(0.8);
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

  it('centres a point in what the panels leave free', () => {
    const area = freeArea(cam, { top: 40, right: 300, bottom: 0, left: 100 });
    const centred = centreIn({ ...cam, zoom: 2 }, { x: 10, y: 20 }, area);
    const middle = { x: (100 + 500) / 2, y: (40 + 600) / 2 };
    const found = screenToWorld(centred, middle);
    expect(found.x).toBeCloseTo(10);
    expect(found.y).toBeCloseTo(20);
    expect(isInArea(centred, { x: 10, y: 20 }, area, 100)).toBe(true);
    expect(isInArea(centred, screenToWorld(centred, { x: 600, y: 300 }), area)).toBe(false);
  });

  it('ignores panels that cover everything', () => {
    const area = freeArea(cam, { top: 40, right: 0, bottom: 0, left: 790 });
    expect(area).toEqual({ left: 0, right: 800, top: 40, bottom: 600 });
  });
});
