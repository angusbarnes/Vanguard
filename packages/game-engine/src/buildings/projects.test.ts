import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { builderCount, nextProjectStart, rescheduleProjects, type Project } from './projects';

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

  it('follow a change in the number of builders, but never stop once begun', () => {
    const projects = order(2, 10, 4, 3, 5); // Start at 0, 0, 4 and 7.
    expect(rescheduleProjects(projects, 1, 3)).toEqual([
      { id: 2, startsAt: 1, completesAt: 4 },
      { id: 3, startsAt: 4, completesAt: 9 },
    ]);
    // Two are at work and go on, so a single builder is free after both.
    expect(rescheduleProjects(projects, 1, 1)).toEqual([
      { id: 2, startsAt: 10, completesAt: 13 },
      { id: 3, startsAt: 13, completesAt: 18 },
    ]);
  });
});

describe('the number of builders', () => {
  const shipped = loadDefaultDefinitions();
  const { baseBuilders } = shipped.config.construction;
  const registry = {
    ...shipped,
    buildings: new Map([
      ...shipped.buildings,
      ['outpost', { ...shipped.buildings.get('outpost')!, housesBuilders: 2 }],
      ['capital', { ...shipped.buildings.get('capital')!, housesBuilders: 1 }],
    ]),
  };
  const house = { type: 'outpost', activeFrom: 10, damagedAt: null, population: 0 };

  it('grows with every finished building that houses some', () => {
    expect(builderCount(registry, [], 10)).toBe(baseBuilders);
    expect(builderCount(registry, [house], 9)).toBe(baseBuilders);
    expect(builderCount(registry, [house, house], 10)).toBe(baseBuilders + 4);
    expect(builderCount(shipped, [house], 10)).toBe(baseBuilders);
  });

  it('does not count a damaged building, unless it works all the same', () => {
    expect(builderCount(registry, [{ ...house, damagedAt: 12 }], 15)).toBe(baseBuilders);
    const capital = { ...house, type: 'capital', damagedAt: 12 };
    expect(builderCount(registry, [capital], 15)).toBe(baseBuilders + 1);
  });

  it("counts a builders' hut only while there are 100 people for it", () => {
    const hut = { type: 'builders_hut', activeFrom: 10, damagedAt: null, population: 0 };
    const homes = (people: number) => ({ ...hut, type: 'house', population: people });
    expect(builderCount(shipped, [hut, homes(50), homes(49)], 10)).toBe(baseBuilders);
    expect(builderCount(shipped, [hut, hut, homes(50), homes(50)], 10)).toBe(baseBuilders + 1);
    expect(builderCount(shipped, [hut, hut, homes(120), homes(80)], 10)).toBe(baseBuilders + 2);
    expect(builderCount(shipped, [homes(200)], 10)).toBe(baseBuilders);
  });
});
