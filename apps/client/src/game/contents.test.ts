import { describe, expect, it } from 'vitest';
import type { OwnedBuilding } from '@vanguard/shared';
import { fullAt } from './contents';

const HOUR = 3_600_000;
const answeredAt = Date.parse('2027-01-01T12:00:00Z');

const mine = (stored: number, damagedAt: string | null = null) =>
  ({
    buildingType: 'mine',
    damagedAt,
    production: {
      assetId: 'iron',
      ratePerHour: 10,
      capacity: 100,
      stored,
      lastProductionAt: new Date(answeredAt).toISOString(),
    },
  }) as unknown as OwnedBuilding;

describe('the moment a storage is full', () => {
  it('is worked out from the rate while there is room', () => {
    expect(fullAt(mine(80))).toBe(answeredAt + 2 * HOUR);
  });

  it('has passed for a full storage, also if the browser clock is behind the server', () => {
    const browserNow = answeredAt - 1_500;
    expect(fullAt(mine(100))).toBeLessThan(browserNow);
    expect(fullAt(mine(130))).toBeLessThan(browserNow);
  });

  it('has come for a warehouse without room, and is unknown for any other', () => {
    const warehouse = (freeSpace: number, status = 'active') =>
      ({ buildingType: 'warehouse', status, freeSpace }) as unknown as OwnedBuilding;
    expect(fullAt(warehouse(0))).toBe(-Infinity);
    expect(fullAt(warehouse(1))).toBeNull();
    expect(fullAt(warehouse(0, 'under_construction'))).toBeNull();
  });

  it('never comes for a building that damage stopped before', () => {
    expect(fullAt(mine(80, new Date(answeredAt).toISOString()))).toBeNull();
  });
});
