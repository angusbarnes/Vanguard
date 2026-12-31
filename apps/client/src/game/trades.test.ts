import { describe, expect, it } from 'vitest';
import type { OwnedBuilding } from '@vanguard/shared';
import { missingUnits, sourcesFor } from './trades';

const barracks = (id: string, infantry: number) =>
  ({ id, contents: { infantry } }) as unknown as OwnedBuilding;
const holders = [barracks('a', 5), barracks('b', 8)];

describe('sourcesFor', () => {
  it('takes units out of the preferred building first', () => {
    expect(sourcesFor({ infantry: 10 }, holders, 'b')).toEqual([
      { buildingId: 'b', units: { infantry: 8 } },
      { buildingId: 'a', units: { infantry: 2 } },
    ]);
  });

  it('leaves out what is not needed, and tells when there are too few', () => {
    const enough = sourcesFor({ infantry: 5 }, holders, 'a');
    expect(enough).toHaveLength(1);
    expect(missingUnits({ infantry: 5 }, enough)).toBe(false);
    expect(missingUnits({ infantry: 20 }, sourcesFor({ infantry: 20 }, holders, 'a'))).toBe(true);
  });
});
