import { describe, expect, it } from 'vitest';
import { abilitiesOf, reachOf } from './abilities';
import { definitions } from './definitions';

const of = (id: string) => definitions.buildings.get(id)!;

describe('what buildings can do, in words', () => {
  it('comes from their definitions', () => {
    expect(abilitiesOf(of('power_station'))).toEqual([
      'Uses 2 fuel an hour, and stops without',
      '+50% work speed of your industry within 4 tiles',
    ]);
    expect(abilitiesOf(of('clock_tower'))).toEqual([
      'One in the whole world',
      '+15% production everywhere',
      '+15% work speed everywhere',
      '+15% convoy speed everywhere',
    ]);
    expect(abilitiesOf(of('scrapyard'))).toEqual([
      "Recovers 50% of everybody's guns and vehicles lost within 10 tiles, as 40 iron, 10 copper each",
    ]);
    expect(abilitiesOf(of('mine'))).toEqual([]);
  });

  it('includes how far they reach', () => {
    expect(
      ['warehouse', 'radio_tower', 'apiary', 'clock_tower', 'mine'].map((id) => reachOf(of(id))),
    ).toEqual([of('warehouse').storage!.radius, 12, 3, null, null]);
  });
});
