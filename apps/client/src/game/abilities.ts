import type { AuraStat, BuildingDefinition, OwnedBuilding } from '@vanguard/shared';
import { recipesFor, type AuraSite } from '@vanguard/game-engine';
import { buildingName, definitions } from './definitions';
import { formatAmounts } from './format';

/**
 * What buildings can do, in words. Everything comes from the definitions, so a
 * new combination of abilities describes itself.
 */

const STAT: Record<AuraStat, string> = {
  production: 'production',
  work_speed: 'work speed',
  convoy_speed: 'convoy speed',
};

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "farms", "power station": the types that an aura is for. */
const targets = (on: readonly string[]) =>
  on
    .map((id) =>
      id.startsWith('#')
        ? (definitions.tags.get(id.slice(1))?.name ?? id).toLowerCase()
        : buildingName(id).toLowerCase(),
    )
    .join(' and ');

const REVEALS = { armies: 'armies', garrisons: 'garrisons', cargo: 'convoys' } as const;

/** What it does to its surroundings, and what it needs for that. */
export function influencesOf(
  d: BuildingDefinition,
  /** What the owner's research adds to hospitals. */
  { recoveryPercent = 0 } = {},
): string[] {
  const { limit, upkeep, auras = [], toll, recovers, exhibits, reveals } = d;
  const lines: (string | undefined | false)[] = [
    limit?.perWorld !== undefined &&
      (limit.perWorld === 1 ? 'One in the whole world' : `${limit.perWorld} in the whole world`),
    limit?.perPlayer !== undefined && `At most ${limit.perPlayer} for each player`,
    upkeep && `Uses ${formatAmounts(upkeep)} an hour, and stops without`,
    ...auras.map(({ stat, percent, radius, on }) => {
      const where = radius === null ? ' everywhere' : ` within ${radius} tiles`;
      return `+${percent}% ${STAT[stat]}${on ? ` of your ${targets(on)}` : ''}${where}`;
    }),
    auras.some((a) => a.stat === 'convoy_speed' && a.radius !== null) &&
      'Convoys need one at both ends of their way',
    toll && `Takes ${toll.percent}% of others' convoys within ${toll.radius} tiles`,
    recovers &&
      `Recovers ${recovers.percent + (recovers.units === 'soldiers' ? recoveryPercent : 0)}% of ${recovers.from === 'owner' ? 'your' : "everybody's"} ${
        recovers.units === 'soldiers' ? 'soldiers' : 'guns and vehicles'
      } lost within ${recovers.radius} tiles${
        recovers.gives ? `, as ${formatAmounts(recovers.gives)} each` : ''
      }`,
    exhibits &&
      `Shows ${plural(exhibits.capacity, 'trophy', 'trophies')}, for ${formatAmounts(
        exhibits.incomePerDayEach,
      )} a day each`,
    reveals &&
      `Shows what is in others' ${reveals.what.map((w) => REVEALS[w]).join(', ')} within ${
        reveals.radius
      } tiles`,
  ];
  return lines.filter((line) => typeof line === 'string');
}

function describeStorage(storage: NonNullable<BuildingDefinition['storage']>): string {
  const { capacity, collects, supplies, radius } = storage;
  const services = [collects && 'collect from', supplies && 'supply'].filter(Boolean).join(' and ');
  return `Stores ${capacity.toLocaleString()} goods${
    services ? `, and can ${services} buildings within ${radius} tiles` : ''
  }`;
}

/** Everything worth knowing before building one. */
export function abilitiesOf(d: BuildingDefinition): string[] {
  const { housesBuilders, peopleRequired, storage, recycles, housing, cover, guns } = d;
  const lines: (string | undefined | false)[] = [
    d.territory &&
      (d.territory.independent
        ? 'Holds the land around it, where nobody else can build'
        : 'Extends your land, while it is connected to a capital'),
    housesBuilders !== undefined &&
      `Houses ${housesBuilders} more ${housesBuilders === 1 ? 'builder' : 'builders'}${
        peopleRequired ? `, once ${peopleRequired} people run it` : ''
      }`,
    storage && describeStorage(storage),
    recycles &&
      `Destroys ${recycles.perHour.toLocaleString()} of them an hour, with a ${recycles.coinChancePercent}% chance of a coin for each`,
    d.trading && 'Opens trade with other players',
    d.market && 'Opens the commodities market',
    d.bank && `An account for ${d.bank.limit.toLocaleString()} coins, which can be raided`,
    housing && `Room for ${housing.capacity} people`,
    cover !== undefined && `Your armies beside it take ${cover}% less damage`,
    guns &&
      `Fires ${guns.range} tiles, every ${guns.everyMinutes} minutes${
        guns.needsGarrison ? ', with soldiers in or beside it' : ''
      }${guns.shells > 0 ? `, ${guns.shells} shell a volley` : ''}`,
  ];
  return [...lines.filter((line) => typeof line === 'string'), ...influencesOf(d)];
}

/** How far it reaches, in tiles: the circle on the map while it is selected. */
export const reachOf = (d: BuildingDefinition | undefined): number | null =>
  d?.storage?.radius ??
  d?.toll?.radius ??
  d?.recovers?.radius ??
  d?.reveals?.radius ??
  d?.auras?.find((a) => a.radius !== null)?.radius ??
  null;

/** How much other buildings add to something here, in percent. */
export const boostOf = (building: OwnedBuilding, stat: AuraStat): number =>
  building.boosts.filter((b) => b.stat === stat).reduce((sum, b) => sum + b.percent, 0);

/** The help that makes a difference to this building: a farm gains nothing from a railway. */
export function usefulBoosts(b: OwnedBuilding, d: BuildingDefinition): OwnedBuilding['boosts'] {
  const uses: Record<AuraStat, boolean> = {
    production: d.production !== null,
    work_speed: recipesFor(definitions, d.id).length > 0,
    convoy_speed: !!d.storage || !!d.effects,
  };
  return b.boosts.filter((boost) => uses[boost.stat]);
}

/** "+25% production (Apiary)" */
export const describeBoost = (b: OwnedBuilding['boosts'][number]): string =>
  `+${b.percent}% ${STAT[b.stat]} (${buildingName(b.sourceType)})`;

/** A building as the rules about auras see it. */
export const auraSiteOf = (b: OwnedBuilding): AuraSite => ({
  id: b.id,
  type: b.buildingType,
  x: b.x,
  y: b.y,
  activeFrom: Date.parse(b.constructionCompletesAt),
  damagedAt: b.damagedAt === null ? null : Date.parse(b.damagedAt),
  supplied: b.supplied && {
    from: Date.parse(b.supplied.from),
    until: Date.parse(b.supplied.until),
  },
});
