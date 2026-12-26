import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { validatePlacement, workableDeposits, type PlacementInput } from './placement';
import { isWithinRadius } from './range';

const registry = loadDefaultDefinitions();
const mine = registry.buildings.get('mine')!;
const lumbermill = registry.buildings.get('lumbermill')!;
const capital = registry.buildings.get('capital')!;

const iron = { x: 5, y: 5, resourceId: 'iron', abundanceGradeId: 'rich', inUse: false };
const wood = { x: 6, y: 6, resourceId: 'wood', abundanceGradeId: 'poor', inUse: false };

const input = (change: Partial<PlacementInput>): PlacementInput => ({
  definition: mine,
  tile: { x: 5, y: 5, terrainId: 'hills' },
  tileOccupied: false,
  chosenDeposit: iron,
  deposits: [iron],
  rivalCapitals: [],
  ...change,
});
const codeFor = (change: Partial<PlacementInput>) => {
  const result = validatePlacement(input(change), registry);
  return result.ok ? 'OK' : result.code;
};

describe('building placement', () => {
  it('allows a mine on its deposit, including on restricted mountains', () => {
    expect(codeFor({})).toBe('OK');
    expect(codeFor({ tile: { x: 5, y: 5, terrainId: 'mountains' } })).toBe('OK');
  });

  it('rejects tiles outside the world and unsuitable terrain', () => {
    expect(codeFor({ tile: null })).toBe('TILE_NOT_FOUND');
    expect(codeFor({ tile: { x: 5, y: 5, terrainId: 'water' } })).toBe('TERRAIN_NOT_ALLOWED');
    // Mountains are restricted: only buildings that list them may be placed.
    expect(codeFor({ definition: capital, tile: { x: 5, y: 5, terrainId: 'mountains' } })).toBe(
      'TERRAIN_NOT_ALLOWED',
    );
  });

  it('requires an explicit, reachable, unused deposit', () => {
    expect(codeFor({ deposits: [] })).toBe('DEPOSIT_NOT_AVAILABLE');
    expect(codeFor({ chosenDeposit: null })).toBe('DEPOSIT_REQUIRED');
    expect(codeFor({ chosenDeposit: { ...iron, resourceId: 'gold' } })).toBe(
      'DEPOSIT_NOT_AVAILABLE',
    );
    expect(codeFor({ deposits: [{ ...iron, inUse: true }] })).toBe('DEPOSIT_IN_USE');
  });

  it('lets a lumbermill work a neighbouring tile but not one further away', () => {
    const mill = { definition: lumbermill, chosenDeposit: wood, deposits: [wood] };
    expect(codeFor(mill)).toBe('OK');
    expect(codeFor({ ...mill, tile: { x: 4, y: 5, terrainId: 'grassland' } })).toBe(
      'DEPOSIT_NOT_AVAILABLE',
    );
    expect(workableDeposits(lumbermill, { x: 5, y: 5 }, [iron, wood])).toEqual([wood]);
    expect(workableDeposits(mine, { x: 5, y: 5 }, [iron, wood])).toEqual([iron]);
  });

  it('rejects occupied tiles', () => {
    expect(codeFor({ tileOccupied: true })).toBe('TILE_OCCUPIED');
  });

  it("rejects land inside another player's capital radius, edge included", () => {
    expect(codeFor({ rivalCapitals: [{ x: 11, y: 5, protectionRadius: 6 }] })).toBe(
      'PROTECTED_BY_CAPITAL',
    );
    expect(codeFor({ rivalCapitals: [{ x: 12, y: 5, protectionRadius: 6 }] })).toBe('OK');
  });

  it('measures radius as a circle', () => {
    expect(isWithinRadius({ x: 0, y: 0 }, { x: 4, y: 4 }, 6)).toBe(true);
    expect(isWithinRadius({ x: 0, y: 0 }, { x: 5, y: 5 }, 6)).toBe(false);
  });
});
