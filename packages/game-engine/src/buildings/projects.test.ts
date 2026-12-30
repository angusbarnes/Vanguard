import { describe, expect, it } from 'vitest';
import { nextProjectStart, rescheduleProjects, type Project } from './projects';

/** Orders projects of these lengths one after another, all at 0. */
const order = (builders: number, ...lengths: number[]): (Project & { id: number })[] => {
  const all: (Project & { id: number })[] = [];
  lengths.forEach((length, id) => {
    const startsAt = nextProjectStart(
      all.map((p) => p.completesAt),
      0,
      builders,
    );
    all.push({ id, startsAt, completesAt: startsAt + length });
  });
  return all;
};
const starts = (projects: Project[]) => projects.map((p) => p.startsAt);

describe('building projects', () => {
  it('start at once while there is a builder, and otherwise when one is free', () => {
    expect(starts(order(2, 10, 4, 3, 5, 1))).toEqual([0, 0, 4, 7, 10]);
    expect(nextProjectStart([5, 8], 6, 2)).toBe(6); // One of them has ended.
    expect(nextProjectStart([5, 8], 5, 1)).toBe(8);
  });

  it('never have more at work than there are builders', () => {
    const projects = order(5, 9, 3, 7, 7, 2, 8, 1, 1, 6, 4, 12, 5);
    for (let time = 0; time < 40; time++) {
      const atWork = projects.filter((p) => p.startsAt <= time && time < p.completesAt);
      expect(atWork.length).toBeLessThanOrEqual(5);
      // Nobody waits while a builder is free.
      if (atWork.length < 5) expect(projects.some((p) => p.startsAt > time)).toBe(false);
    }
  });

  it('move up when one before them is gone', () => {
    const [first, , ...rest] = order(2, 10, 4, 3, 5, 1);
    // The second is destroyed at 1: those at 4, 7 and 10 come 3 earlier, or as soon as they can.
    expect(rescheduleProjects([first!, ...rest], 1, 2)).toEqual([
      { id: 2, startsAt: 1, completesAt: 4 },
      { id: 3, startsAt: 4, completesAt: 9 },
      { id: 4, startsAt: 9, completesAt: 10 },
    ]);
    // One that has started is not touched, and without a change there is nothing to do.
    expect(rescheduleProjects(order(2, 10, 4, 3), 5, 2)).toEqual([]);
  });
});
