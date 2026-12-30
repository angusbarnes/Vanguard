import { describe, expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import {
  missingPrerequisites,
  researchCompletesAt,
  researchPointsAt,
  researchProgressAt,
} from './research';

const at = (hours: number) => hours * HOUR_MS;
const university = (activeFromHour: number) => ({
  activeFrom: at(activeFromHour),
  pointsPerHour: 10,
});

describe('interrupted research', () => {
  it('neither loses nor gains anything when it is banked', () => {
    const goal = { countedFrom: 0, banked: 0, points: 40 };
    const sources = [{ activeFrom: 0, pointsPerHour: 7.3 }];
    const undisturbed = researchCompletesAt(goal, sources)!;
    let project = goal;
    let paused = 0;
    for (const at of [1, 1_234_567, 5_000_001, 12_345_678]) {
      // It stops at this moment and goes on an hour later.
      const stop = at + paused;
      const banked = researchProgressAt(project, sources, stop);
      expect(researchCompletesAt({ ...project, banked, countedFrom: stop }, [])).toBeNull();
      paused += HOUR_MS;
      project = { ...project, banked, countedFrom: stop + HOUR_MS };
    }
    expect(researchCompletesAt(project, sources)).toBe(undisturbed + paused);
  });
});

describe('research progress', () => {
  const project = { countedFrom: at(1), banked: 0, points: 60 };

  it('counts from the start of the project, whatever the university did before', () => {
    expect(researchPointsAt(project, [university(0)], at(1))).toBe(0);
    expect(researchPointsAt(project, [university(0)], at(2.55))).toBe(15);
    expect(researchCompletesAt(project, [university(0)])).toBe(at(7));
  });

  it('speeds up when another university joins', () => {
    const both = [university(3), university(0)];
    expect(researchPointsAt(project, both, at(3))).toBe(20);
    expect(researchPointsAt(project, both, at(4))).toBe(40);
    expect(researchCompletesAt(project, both)).toBe(at(5));
  });

  it('is not affected by universities that arrive too late', () => {
    expect(researchCompletesAt(project, [university(0), university(50)])).toBe(at(7));
  });

  it('never finishes without a university, and never exceeds the goal', () => {
    expect(researchCompletesAt(project, [])).toBeNull();
    expect(researchPointsAt(project, [university(0)], at(100))).toBe(60);
  });

  it('completes in the very millisecond the last point is earned', () => {
    for (let i = 1; i < 300; i++) {
      const p = { countedFrom: i * 7_919, banked: 0, points: i };
      const sources = [
        { activeFrom: 0, pointsPerHour: 7.3 },
        { activeFrom: i * 61_001, pointsPerHour: 3.1 },
      ];
      const done = researchCompletesAt(p, sources)!;
      expect(researchPointsAt(p, sources, done)).toBe(p.points);
      expect(researchPointsAt(p, sources, done - 1)).toBe(p.points - 1);
    }
  });
});

it('lists missing prerequisites', () => {
  const registry = loadDefaultDefinitions();
  expect(missingPrerequisites(registry, 'deep_mining', new Set())).toEqual(['improved_mining']);
  expect(missingPrerequisites(registry, 'deep_mining', new Set(['improved_mining']))).toEqual([]);
});
