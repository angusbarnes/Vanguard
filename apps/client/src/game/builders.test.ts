import { describe, expect, it } from 'vitest';
import type { MapBuilding, Period } from './bridge';
import { BuilderCrew } from './builders';

const MINUTE = 60_000;
const minutes = (from: number, to: number): Period => ({
  startsAt: from * MINUTE,
  completesAt: to * MINUTE,
});

function building(id: string, x: number, change: Partial<MapBuilding> = {}): MapBuilding {
  return {
    id,
    x,
    y: 0,
    buildingType: 'mine',
    name: null,
    ownerId: 'alice',
    own: true,
    colour: 1,
    underConstruction: false,
    construction: minutes(0, 0),
    repair: null,
    health: 1,
    radius: null,
    defensiveRadius: null,
    reach: null,
    fullAt: null,
    makes: null,
    ...change,
  };
}
const capital = building('capital', 0, { buildingType: 'capital', radius: 5 });
const site = (id: string, x: number, from: number, to: number) =>
  building(id, x, { underConstruction: true, construction: minutes(from, to) });

/** Which tile each builder is on. */
const tiles = (crew: BuilderCrew, minute: number) =>
  crew.update(minute * MINUTE).map((b) => Math.floor(b.position.x));

describe('builders', () => {
  it('walk from the nearest capital and go round the corners of the site', () => {
    const crew = new BuilderCrew();
    crew.setBuildings([building('far', 90, { radius: 5 }), capital, site('a', 10, 0, 60)]);
    const [start] = crew.update(0);
    expect(start).toMatchObject({ position: { x: 0.5, y: 0.5 } });
    expect(start?.walkingTo).not.toBeNull();
    expect(tiles(crew, 1)[0]).toBe(5);
    const corners = new Set<string>();
    for (let minute = 4; minute < 20; minute++) {
      const [b] = crew.update(minute * MINUTE);
      expect(Math.floor(b!.position.x)).toBe(10);
      if (!b!.walkingTo) corners.add(`${b!.position.x},${b!.position.y}`);
    }
    expect(corners.size).toBe(4);
  });

  it('are already at work for a player who has just arrived', () => {
    const crew = new BuilderCrew();
    crew.setBuildings([capital, site('a', 10, 0, 60)]);
    expect(tiles(crew, 30)).toEqual([10]);
  });

  it('go on to the nearest project without a builder, and home when there is none', () => {
    const crew = new BuilderCrew();
    const queued = [site('c', 30, 20, 40), site('b', 14, 20, 40)];
    crew.setBuildings([capital, site('a', 10, 0, 20), ...queued]);
    expect(crew.update(19 * MINUTE)).toHaveLength(1);
    const [first, second] = crew.update(20 * MINUTE);
    expect(first).toMatchObject({ id: 1, walkingTo: { y: expect.any(Number) } });
    expect(Math.floor(first!.walkingTo!.x)).toBe(14);
    expect(second!.position).toEqual({ x: 0.5, y: 0.5 }); // For the other, a new one.
    expect(tiles(crew, 39)).toEqual([14, 30]);
    expect(crew.update(40 * MINUTE).map((b) => b.walkingTo)).toEqual([
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ]);
    expect(crew.update(50 * MINUTE)).toEqual([]);
  });

  it('work for their own player only, on repairs as well', () => {
    const crew = new BuilderCrew();
    const bob = { ownerId: 'bob', colour: 2 };
    crew.setBuildings([
      capital,
      site('a', 10, 0, 20),
      building('b', 11, { ...bob, repair: minutes(20, 40) }),
    ]);
    crew.update(19 * MINUTE);
    const [alices, bobs] = crew.update(20 * MINUTE);
    expect(alices).toMatchObject({ colour: 1, walkingTo: { x: 0.5, y: 0.5 } });
    // Without a capital, builders appear where they are needed.
    expect(bobs).toMatchObject({ colour: 2, walkingTo: null });
    expect(Math.floor(bobs!.position.x)).toBe(11);
  });

  it('leave when the project is gone', () => {
    const crew = new BuilderCrew();
    crew.setBuildings([capital, site('a', 10, 0, 60)]);
    crew.update(30 * MINUTE);
    crew.setBuildings([capital]);
    expect(crew.update(30 * MINUTE)[0]?.walkingTo).toEqual({ x: 0.5, y: 0.5 });
  });
});
