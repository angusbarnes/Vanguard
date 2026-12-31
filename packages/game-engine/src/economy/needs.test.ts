import { describe, expect, it } from 'vitest';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { amountMeeting, assetsMeeting, drawFrom, needName, timesAffordable } from './needs';

const registry = loadDefaultDefinitions();

describe('needs that several goods can meet', () => {
  it('knows what has a tag', () => {
    expect(assetsMeeting(registry, '#animal_feed')).toEqual(['wheat', 'corn']);
    expect(assetsMeeting(registry, '#food')).toEqual(
      expect.arrayContaining(['potatoes', 'fish', 'steak', 'eggs']),
    );
    expect(assetsMeeting(registry, 'iron')).toEqual(['iron']);
    expect(needName(registry, '#animal_feed')).toBe('Animal feed');
    expect(amountMeeting(registry, '#animal_feed', { wheat: 3, corn: 4, iron: 9 })).toBe(7);
  });

  it('empties the first source before the next, and one kind before another', () => {
    const { taken, missing } = drawFrom(registry, { '#animal_feed': 10 }, [
      { accountId: 'near', holds: { corn: 3, wheat: 2 } },
      { accountId: 'far', holds: { wheat: 20 } },
    ]);
    expect(Object.fromEntries(taken)).toEqual({ near: { corn: 3, wheat: 2 }, far: { wheat: 5 } });
    expect(missing).toEqual({});
  });

  it('keeps for a particular need what a tag could also have taken', () => {
    const holds = { eggs: 5, steak: 5 };
    const draw = drawFrom(registry, { '#food': 5, eggs: 5 }, [{ accountId: 'a', holds }]);
    expect(draw.missing).toEqual({});
    const more = drawFrom(registry, { '#food': 6, eggs: 5 }, [{ accountId: 'a', holds }]);
    expect(more.missing).toEqual({ '#food': 1 });
  });

  it('says how often a recipe can be made', () => {
    const chicks = registry.recipes.get('chicks')!.inputs;
    expect(timesAffordable(registry, chicks, { eggs: 50, wheat: 3, corn: 5 }, 100)).toBe(4);
    expect(timesAffordable(registry, chicks, { eggs: 50 }, 100)).toBe(0);
    expect(timesAffordable(registry, { iron: 1 }, { iron: 500 }, 100)).toBe(100);
  });
});
