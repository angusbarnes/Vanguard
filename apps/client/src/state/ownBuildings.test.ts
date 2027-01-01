import { describe, expect, it } from 'vitest';
import type { OwnedBuilding } from '@vanguard/shared';
import { mergeOwn } from './ownBuildings';

const building = (id: string, population = 0) => ({ id, population }) as OwnedBuilding;

describe('reloading some buildings', () => {
  it('replaces them, drops those that are gone and leaves the rest', () => {
    const known = {
      buildings: [building('a'), building('b'), building('c')],
      freeConstructions: ['mine'],
    };
    const loaded = { buildings: [building('b', 5), building('d')], freeConstructions: [] };
    const merged = mergeOwn(known, new Set(['b', 'c', 'd']), loaded);
    expect(merged.buildings).toEqual([building('a'), building('b', 5), building('d')]);
    expect(merged.freeConstructions).toEqual([]);
  });
});
