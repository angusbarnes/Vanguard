import type { BuildingDefinition } from '@vanguard/shared';
import { describe, expect, it } from 'vitest';
import { constructionCost } from './costs';

const definition = (costMultiplier?: number) =>
  ({
    construction: { cost: { wood: 100, iron: 5 }, ...(costMultiplier && { costMultiplier }) },
  }) as unknown as BuildingDefinition;

describe('what the next building costs', () => {
  it('is the list price without a multiplier, however many there are', () => {
    expect(constructionCost(definition(), 4)).toEqual({ wood: 100, iron: 5 });
  });

  it('is that many times dearer for each one the player has', () => {
    expect(constructionCost(definition(3), 0)).toEqual({ wood: 100, iron: 5 });
    expect(constructionCost(definition(3), 1)).toEqual({ wood: 300, iron: 15 });
    expect(constructionCost(definition(3), 2)).toEqual({ wood: 900, iron: 45 });
  });
});
