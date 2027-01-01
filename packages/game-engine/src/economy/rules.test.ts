import { describe, expect, it } from 'vitest';
import type { BuildingDefinition } from '@vanguard/shared';
import { divideContents, productionAfterRepair } from '../buildings/damage';
import { isFreeBuilding, projectsAt } from '../buildings/projects';
import { DAY_MS, HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import type { BuildingState } from '../military/simulation';
import { bankProgress, researchCompletesAt } from '../research/research';
import { deliveryRoute } from '../trade/route';
import { collectableGoods, collectionRefusal } from './collection';
import { incomeDue } from './income';
import { quoteOrder } from './market';
import { payingStores, type Source } from './needs';
import { feedFromStores } from './population';
import { planJob, recipeRefusal } from './recipes';
import {
  capitalRadius,
  capitalReaches,
  distribute,
  freeSpace,
  lacksRoomFor,
  mainRoom,
  roomFor,
} from './storage';
import { isStillSupplied, supplyFor } from './upkeep';

/** The decisions that the server only carries out (spec 4.2). */

const registry = loadDefaultDefinitions();
const building = (id: string) => registry.buildings.get(id)!;

describe('collecting', () => {
  it('takes what a building holds and has made, but no units', () => {
    const goods = collectableGoods(registry, { iron: 5, infantry: 3 }, { iron: 2, wood: 1 });
    expect(goods).toEqual({ iron: 7, wood: 1 });
  });

  it('refuses units, and more than there is', () => {
    expect(collectionRefusal(registry, { iron: 5 }, { iron: 5 })).toBeNull();
    expect(collectionRefusal(registry, { iron: 6 }, { iron: 5 })).toEqual({
      code: 'INSUFFICIENT_ASSETS',
      assetId: 'iron',
      held: 5,
    });
    expect(collectionRefusal(registry, { infantry: 1 }, {})?.code).toBe('UNITS_NOT_COLLECTABLE');
  });

  it('fills one store after the other, and leaves the rest', () => {
    const store = (accountId: string, free: number) => ({
      accountId,
      room: { of: 'everything' as const, free },
    });
    const stores = [store('near', 10), store('full', 0), store('far', 5)];
    expect(distribute({ iron: 8, wood: 20 }, stores)).toEqual({
      parts: [
        { to: 'near', goods: { iron: 8, wood: 2 } },
        { to: 'far', goods: { wood: 5 } },
      ],
      left: { wood: 13 },
    });
    expect(distribute({ wood: 1 }, stores)).toEqual({ parts: [], left: { wood: 1 } });
  });

  it('puts as much of each item into the main inventory as its limit allows', () => {
    const limit = registry.config.mainInventoryLimit;
    const main = { accountId: 'main', room: mainRoom(registry, { iron: limit - 5 }, { iron: 2 }) };
    expect(roomFor(main.room, 'iron')).toBe(3);
    expect(roomFor(main.room, 'wood')).toBe(limit);
    expect(distribute({ iron: 10, wood: 10 }, [main])).toEqual({
      parts: [{ to: 'main', goods: { iron: 3, wood: 10 } }],
      left: { iron: 7 },
    });
    expect(roomFor(main.room, 'iron')).toBe(0);
    expect(roomFor(main.room, 'wood')).toBe(limit - 10);
    // What is above the limit already stays, and takes nothing away from the rest.
    const over = mainRoom(registry, { iron: 5 * limit }, {});
    expect(roomFor(over, 'iron')).toBe(0);
    expect(lacksRoomFor({ wood: 1, iron: 1 }, over)).toBe('iron');
    expect(lacksRoomFor({ wood: limit }, over)).toBeNull();
  });

  it('keeps room for what is on its way', () => {
    expect(freeSpace(100, 30, 20)).toBe(50);
    expect(freeSpace(100, 90, 20)).toBe(0);
  });

  it('reaches as far as the radius of a capital', () => {
    const at = (tileX: number, buildingType = 'capital') => ({
      id: 'x',
      buildingType,
      tileX,
      tileY: 0,
    });
    const radius = capitalRadius(registry, 'capital')!;
    expect(capitalReaches(registry, at(0), at(radius))).toBe(true);
    expect(capitalReaches(registry, at(0), at(radius + 1))).toBe(false);
    expect(capitalReaches(registry, at(0, 'warehouse'), at(0))).toBe(false);
  });
});

describe('income', () => {
  const plain: BuildingDefinition = { ...building('capital'), incomePerDay: { wood: 24 } };
  const museum: BuildingDefinition = {
    ...building('capital'),
    incomePerDay: undefined,
    exhibits: { capacity: 2, incomePerDayEach: { coins: 24 } },
  };
  const hours = (n: number) => ({ start: 0, from: 0, until: n * HOUR_MS });

  it('is still owed while it is less than one unit', () => {
    expect(incomeDue(plain, 0, hours(0.5))).toBeNull();
    expect(incomeDue(plain, 0, hours(2))).toEqual({ wood: 2 });
  });

  it('of a museum is for the trophies in it, and an empty one is paid up', () => {
    expect(incomeDue(museum, 0, hours(1))).toEqual({});
    expect(incomeDue(museum, 1, hours(1))).toEqual({ coins: 1 });
    expect(incomeDue(museum, 5, hours(1))).toEqual({ coins: 2 });
  });
});

describe('upkeep', () => {
  it('goes on without a gap, or starts anew', () => {
    const paid = { from: 0, until: 100 };
    expect(isStillSupplied(null, 0)).toBe(false);
    expect(isStillSupplied(paid, 101)).toBe(false);
    expect(supplyFor(paid, 100, 50)).toEqual({ from: 0, until: 150 });
    expect(supplyFor(paid, 101, 50)).toEqual({ from: 101, until: 151 });
    expect(supplyFor(null, 7, 50)).toEqual({ from: 7, until: 57 });
  });
});

describe('a meal', () => {
  it('comes from the stores of each house, and shared stores run out', () => {
    const { eats, peoplePerFood } = registry.config.population;
    const food = eats.startsWith('#') ? registry.tags.get(eats.slice(1))!.members[0]! : eats;
    const people = 2 * peoplePerFood;
    const house = (id: string) => ({ id, population: people, capacity: people, damaged: false });
    const shared = { accountId: 'shared', holds: { [food]: 3 } };
    const own = { accountId: 'own', holds: { [food]: 1 } };
    const meal = feedFromStores(
      registry,
      [house('a'), house('b')],
      new Map([
        ['a', [shared]],
        ['b', [shared, own]],
      ]),
    );
    expect(meal.taken).toEqual([
      { accountId: 'shared', amounts: { [food]: 2 } },
      { accountId: 'shared', amounts: { [food]: 1 } },
      { accountId: 'own', amounts: { [food]: 1 } },
    ]);
    expect(meal.eaten).toBe(4);
    expect(shared.holds[food]).toBe(3); // The stores themselves are not touched.
  });
});

describe('the stores that pay', () => {
  const stores: Source[] = [
    { accountId: 'small', holds: { iron: 1 } },
    { accountId: 'big', holds: { wood: 9 } },
  ];
  it('are the chosen one alone, or all of them with the fullest first', () => {
    const ids = (chosen: string | null) =>
      payingStores(stores, chosen).stores.map((s) => s.accountId);
    expect(ids('small')).toEqual(['small']);
    expect(ids(null)).toEqual(['big', 'small']);
    expect(ids('gone')).toEqual(['big', 'small']);
    expect(payingStores(stores, 'gone').isChosen).toBe(false);
  });
});

describe('a job', () => {
  const [recipe] = registry.recipes.values();
  it('has its end decided when it starts', () => {
    const boost = {
      stat: 'work_speed' as const,
      percent: 100,
      from: 10,
      until: null,
      sourceId: 's',
      sourceType: 's',
    };
    const slow = planJob(recipe!, 2, [boost], 0);
    const fast = planJob(recipe!, 2, [boost], 10);
    expect(fast.completesAt - 10).toBe(Math.ceil(slow.completesAt / 2));
  });

  it('needs the right building and research', () => {
    const made = { ...recipe!, madeAt: ['factory'], requiresResearch: 'r' };
    expect(recipeRefusal(made, 'farm', new Set(['r']))).toBe('RECIPE_NOT_AVAILABLE');
    expect(recipeRefusal(made, 'factory', new Set())).toBe('RESEARCH_REQUIRED');
    expect(recipeRefusal(made, 'factory', new Set(['r']))).toBeNull();
  });
});

describe('building', () => {
  it('counts what is at work or waiting', () => {
    const work = {
      construction: { startsAt: 0, completesAt: 10 },
      repair: { startsAt: 20, completesAt: 30 },
    };
    expect(projectsAt(work, 5).map((p) => p.kind)).toEqual(['construction', 'repair']);
    expect(projectsAt(work, 10).map((p) => p.kind)).toEqual(['repair']);
    expect(projectsAt({ construction: null, repair: null }, 0)).toEqual([]);
  });

  it('is free the first time, and for some again after a loss', () => {
    const type = (freeFirst: boolean, freeAfterLoss: boolean): BuildingDefinition => {
      const base = building('capital');
      return { ...base, construction: { ...base.construction, freeFirst, freeAfterLoss } };
    };
    const lost = { destroyed: true };
    const standing = { destroyed: false };
    expect(isFreeBuilding(type(false, true), 0, [])).toBe(false);
    expect(isFreeBuilding(type(true, false), 0, [])).toBe(true);
    expect(isFreeBuilding(type(true, false), 1, [lost])).toBe(false);
    expect(isFreeBuilding(type(true, true), 1, [lost])).toBe(true);
    expect(isFreeBuilding(type(true, true), 2, [lost])).toBe(false);
    expect(isFreeBuilding(type(true, true), 1, [lost, standing])).toBe(false);
  });

  it('goes on producing after a repair where it stopped', () => {
    expect(productionAfterRepair(90, 100, 500)).toBe(490);
    expect(productionAfterRepair(100, 100, 500)).toBe(500);
    expect(productionAfterRepair(600, 100, 500)).toBe(600);
  });

  it('leaves loot only to somebody who is there', () => {
    const contents = { iron: 100, infantry: 4 };
    const taken = divideContents(registry, contents, { captured: {}, canLoot: true });
    expect(taken.loot.iron).toBeGreaterThan(0);
    expect(taken.loot.iron! + taken.lost.iron!).toBe(100);
    expect(divideContents(registry, contents, { captured: {}, canLoot: false })).toEqual({
      loot: {},
      lost: contents,
    });
  });
});

describe('research', () => {
  it('ends at the same time if it is counted in two parts', () => {
    const project = { countedFrom: 0, banked: 0, points: 50 };
    const sources = [{ activeFrom: 0, pointsPerHour: 7 }];
    const later = bankProgress(project, sources, DAY_MS / 8);
    expect(later.countedFrom).toBe(DAY_MS / 8);
    expect(researchCompletesAt(later, sources)).toBe(researchCompletesAt(project, sources));
  });
});

describe('an order at the market', () => {
  const market = [...registry.resources.values()].find((r) => r.market)!.market!;
  const terms = registry.config.market;
  const price = { drift: 0, pressure: 0, spread: null };
  const quote = (side: 'buy' | 'sell', quantity: number, limit?: number, stock = 1000) =>
    quoteOrder(market, terms, price, { side, quantity, limit }, stock);

  it('has a price and moves it', () => {
    expect(quote('sell', 100)).toMatchObject({ ok: true, pressure: 100 });
    expect(quote('buy', 100)).toMatchObject({ ok: true, pressure: -100 });
  });

  it('is refused if the price has moved, or the goods have run out', () => {
    expect(quote('sell', 100, 1e9)).toMatchObject({ ok: false, code: 'PRICE_CHANGED' });
    expect(quote('buy', 100, 0)).toMatchObject({ ok: false, code: 'PRICE_CHANGED' });
    expect(quote('buy', 100, undefined, 99)).toEqual({ ok: false, code: 'MARKET_SOLD_OUT' });
  });
});

describe('the way of traded goods', () => {
  const at = (id: string, ownerId: string, type: string, x: number): BuildingState => ({
    id,
    ownerId,
    type,
    position: { x, y: 0 },
    activeFrom: 0,
    health: 1,
    damagedAt: null,
    units: {},
    training: null,
    defensive: false,
    nextFireAt: null,
  });
  const route = (buildings: BuildingState[], more = {}) => {
    const request = {
      giver: 'g',
      receiver: 'r',
      from: null,
      toBuildingId: null,
      leaving: new Set<string>(),
      ...more,
    };
    const found = deliveryRoute(registry, buildings, request, 0);
    return found && [found.from.x, found.to.id];
  };
  const giver = [at('g1', 'g', 'capital', 0), at('g2', 'g', 'capital', 50)];
  const receiver = [at('store', 'r', 'warehouse', 10), at('capital', 'r', 'capital', 60)];

  it('is the shortest between two capitals', () => {
    expect(route([...giver, ...receiver])).toEqual([50, 'capital']);
  });

  it('ends at the store that was chosen, unless it changes hands too', () => {
    const all = [...giver, ...receiver];
    expect(route(all, { toBuildingId: 'store' })).toEqual([0, 'store']);
    expect(route(all, { toBuildingId: 'store', leaving: new Set(['store']) })).toEqual([
      50,
      'capital',
    ]);
  });

  it('does not exist without any store', () => {
    expect(route(giver)).toBeNull();
  });
});
