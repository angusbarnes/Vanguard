import { CHUNK_SIZE } from '@vanguard/shared';
import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { createRandom } from './random';
import {
  fromRuns,
  isInPatch,
  landInReach,
  Territory,
  toRuns,
  type Ground,
  type LandSource,
} from './territory';

const ground = (size: number, costAt: Ground['costAt'] = () => 1): Ground => ({
  width: size,
  height: size,
  costAt,
});
const source = (
  id: string,
  ownerId: string,
  x: number,
  y: number,
  more: Partial<LandSource> = {},
): LandSource => ({ id, ownerId, x, y, reach: 4.5, independent: true, since: 0, ...more });

/** The owner of every tile, for comparing. */
const everything = (t: Territory, size: number) =>
  Array.from({ length: size * size }, (_, i) =>
    t.ownerAt({ x: i % size, y: Math.floor(i / size) }),
  );

describe('the land within reach of a place', () => {
  it('is nearly a circle on open ground', () => {
    const patch = landInReach(ground(40), { x: 20, y: 20 }, 8.5);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        const distance = Math.hypot(x - 20, y - 20);
        if (distance <= 8) expect(isInPatch(patch, { x, y })).toBe(true);
        if (distance > 8.5) expect(isInPatch(patch, { x, y })).toBe(false);
      }
    }
  });

  it('ends sooner on rough ground, and where a river is', () => {
    const river = ground(40, (x) => (x === 23 ? 4 : 1));
    const patch = landInReach(river, { x: 20, y: 20 }, 6.5);
    expect(isInPatch(patch, { x: 14, y: 20 })).toBe(true);
    expect(isInPatch(patch, { x: 26, y: 20 })).toBe(false);
  });

  it('does not slip through a diagonal river', () => {
    const river = ground(40, (x, y) => (x + y === 43 ? 10 : 1));
    const patch = landInReach(river, { x: 20, y: 20 }, 6.5);
    expect(isInPatch(patch, { x: 21, y: 21 })).toBe(true);
    expect(isInPatch(patch, { x: 22, y: 22 })).toBe(false);
  });

  it('goes around what is in the way', () => {
    const rock = ground(40, (x, y) => (x === 21 && y === 20 ? 30 : 1));
    const patch = landInReach(rock, { x: 20, y: 20 }, 4.5);
    expect(isInPatch(patch, { x: 21, y: 20 })).toBe(false);
    expect(isInPatch(patch, { x: 23, y: 20 })).toBe(true);
  });

  it('stays on the map', () => {
    expect(landInReach(ground(10), { x: 0, y: 9 }, 4.5)).toMatchObject({
      x: 0,
      y: 5,
      width: 5,
      height: 5,
    });
  });
});

describe('territory', () => {
  it('leaves land that several could hold to the one who was there first', () => {
    const t = new Territory(ground(40));
    const alice = source('a', 'alice', 10, 10, { since: 5 });
    const bob = source('b', 'bob', 15, 10, { since: 9 });
    t.update([alice, bob]);
    expect(t.ownerAt({ x: 14, y: 10 })).toBe('alice');
    expect(t.ownerAt({ x: 15, y: 10 })).toBe('bob');
    t.update([bob]);
    expect(t.ownerAt({ x: 14, y: 10 })).toBe('bob');
    expect(t.ownerAt({ x: 9, y: 10 })).toBeNull();
  });

  it('follows a chain of outposts, and loses what is behind a gap', () => {
    const t = new Territory(ground(64));
    const capital = source('c', 'alice', 10, 10);
    const [near, middle, far] = [14, 18, 22].map((x, i) =>
      source(`o${i}`, 'alice', x, 10, { independent: false, since: i }),
    );
    // Whatever order they come in.
    t.update([far!, near!, middle!, capital]);
    expect(t.ownerAt({ x: 26, y: 10 })).toBe('alice');
    t.update([far!, near!, capital]);
    expect(t.ownerAt({ x: 18, y: 10 })).toBe('alice');
    expect(t.ownerAt({ x: 22, y: 10 })).toBeNull();
    t.update([far!, near!, middle!]);
    expect(everything(t, 64).every((owner) => owner === null)).toBe(true);
  });

  it('does not connect outposts to the capital of somebody else', () => {
    const t = new Territory(ground(40));
    t.update([
      source('c', 'alice', 10, 10, { since: 5 }),
      source('o', 'bob', 13, 10, { independent: false }),
    ]);
    expect(t.ownerAt({ x: 13, y: 10 })).toBe('alice');
  });

  it('reports only the zones that became different', () => {
    const size = 4 * CHUNK_SIZE;
    const t = new Territory(ground(size));
    const middle = CHUNK_SIZE / 2;
    const first = source('a', 'alice', middle, middle);
    t.update([first]);
    expect(t.changedSince(0)).toMatchObject([{ x: 0, y: 0 }]);
    const { version } = t;
    t.update([first]);
    expect(t.version).toBe(version);

    const second = source('b', 'alice', 3 * CHUNK_SIZE, middle);
    t.update([first, second]);
    expect(t.changedSince(version).map((z) => z.x)).toEqual([2, 3]);
    // One that holds nothing new changes nothing.
    const before = t.version;
    t.update([first, second, { ...second, id: 'c', since: 1 }]);
    expect(t.version).toBe(before);

    t.update([first]);
    expect(t.changedSince(before).every((z) => z.land.every((o) => o === 0))).toBe(true);
    // Whoever comes new needs to know nothing about land that is nobody's again.
    expect(t.changedSince(0)).toHaveLength(1);
  });

  it('is the same after many changes as when worked out at once', () => {
    const size = 90;
    const random = createRandom(7);
    const pick = (n: number) => Math.floor(random() * n);
    const rough = Array.from({ length: size * size }, () => 1 + random() * 2);
    const land = ground(size, (x, y) => rough[y * size + x]!);
    const kept = new Territory(land);
    const sources = new Map<string, LandSource>();
    for (let i = 0; i < 150; i++) {
      const id = `s${pick(40)}`;
      if (!sources.delete(id) || random() < 0.5) {
        sources.set(
          id,
          source(id, `p${pick(4)}`, pick(size), pick(size), {
            reach: 2 + pick(10),
            independent: random() < 0.4,
            since: pick(5),
          }),
        );
      }
      kept.update([...sources.values()]);
      if (i % 10 > 0) continue;
      const fresh = new Territory(land);
      fresh.update([...sources.values()]);
      expect(everything(kept, size)).toEqual(everything(fresh, size));
    }
  });
});

describe('runs', () => {
  it('can be read back', () => {
    const values = [0, 0, 0, 2, 2, 1, 0];
    expect(toRuns(values)).toEqual([3, 0, 2, 2, 1, 1, 1, 0]);
    expect([...fromRuns(toRuns(values), values.length)]).toEqual(values);
  });
});

it('the definitions have something that holds land by itself', () => {
  const { buildings } = loadDefaultDefinitions();
  expect([...buildings.values()].some((b) => b.territory?.independent)).toBe(true);
});
