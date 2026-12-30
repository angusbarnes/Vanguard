import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import {
  armySpeed,
  distanceBetween,
  isMoving,
  positionAt,
  standingAt,
  tileCentre,
  travelTime,
  type MovementLeg,
} from './movement';

const registry = loadDefaultDefinitions();
const speed = (units: Record<string, number>, research: { id: string; at: number }[] = []) =>
  armySpeed(
    registry,
    units,
    research.map((r) => ({ researchId: r.id, completedAt: r.at })),
    100,
  );

describe('position', () => {
  const leg: MovementLeg = {
    start: { x: 1, y: 10 },
    destination: { x: 5, y: 2 },
    departureAt: 1_000,
    arrivalAt: 5_000,
  };

  it('moves evenly from start to destination, and never beyond', () => {
    expect(positionAt(leg, 0)).toEqual({ x: 1, y: 10 });
    expect(positionAt(leg, 1_000)).toEqual({ x: 1, y: 10 });
    expect(positionAt(leg, 2_000)).toEqual({ x: 2, y: 8 });
    expect(positionAt(leg, 5_000)).toEqual({ x: 5, y: 2 });
    expect(positionAt(leg, 99_000)).toEqual({ x: 5, y: 2 });
  });

  it('counts as arrived at the arrival time', () => {
    expect(isMoving(leg, 4_999)).toBe(true);
    expect(isMoving(leg, 5_000)).toBe(false);
  });

  it('stays put when standing', () => {
    const standing = standingAt(tileCentre({ x: 3, y: 4 }), 700);
    expect(isMoving(standing, 700)).toBe(false);
    for (const now of [0, 700, 9_000]) {
      expect(positionAt(standing, now)).toEqual({ x: 3.5, y: 4.5 });
    }
  });
});

describe('speed', () => {
  it('falls with size and with slow units', () => {
    expect(speed({ infantry: 1 })).toBeCloseTo(7.73, 2);
    expect(speed({ infantry: 20 })).toBeCloseTo(6.94, 2);
    expect(speed({ infantry: 100 })).toBeCloseTo(6.5, 2);
    expect(speed({ cavalry: 20 })).toBeCloseTo(12.5, 1);
    expect(speed({ tank: 10 })).toBeCloseTo(5, 2);
    expect(speed({ infantry: 20, tank: 5 })).toBeCloseTo(6.47, 2);
    expect(speed({})).toBe(0);
  });

  it('rises with research, once completed', () => {
    const plain = speed({ infantry: 20 });
    expect(speed({ infantry: 20 }, [{ id: 'military_logistics', at: 100 }])).toBeCloseTo(
      plain * 1.2,
    );
    expect(speed({ infantry: 20 }, [{ id: 'military_logistics', at: 101 }])).toBe(plain);
    expect(speed({ infantry: 20 }, [{ id: 'improved_mining', at: 0 }])).toBe(plain);
  });

  it('gives the travel time', () => {
    expect(distanceBetween({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(travelTime(20, 5)).toBe(4 * HOUR_MS);
    expect(travelTime(1, 7)).toBe(Math.ceil(HOUR_MS / 7));
  });
});
