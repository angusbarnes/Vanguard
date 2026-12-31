import { MINUTE_MS } from '../clock/game-clock';
import { applyDamage, damageFrom, subtractUnits, unitTotal, type Fire } from './combat';
import { firstContact } from './encounters';
import { distanceBetween, isMoving, positionAt, standingAt, type MapPoint } from './movement';
import {
  changeCourse,
  combatantOf,
  depotsAround,
  deployGuards,
  effectsOf,
  endBombardment,
  endIfDecided,
  garrisonOf,
  hasDugIn,
  haveSafeConduct,
  healArmy,
  isTargetFor,
  linesOf,
  loseUnits,
  mannedFrom,
  marchLeg,
  RANK,
  removeArmy,
  removeBuilding,
  resupply,
  situationOf,
  spendSupplies,
  THERE,
  unitsIn,
  wonBeside,
  type ArmyState,
  type Bombardment,
  type BuildingState,
  type Consider,
  type MilitaryOccurrence,
  type MilitaryState,
  type SimulationContext,
} from './simulation';
import { supplyNeed } from './supply';

/**
 * Fire from a distance: the guns of watchtowers and bunkers (spec 16.8), and
 * artillery that bombards (spec 14.10). Unlike a battle it goes one way, there
 * is no luck in it, and it happens at fixed intervals while there is something
 * to shoot at.
 */

/** Offers the next volley of every building and army that has one. */
export function considerFire(
  ctx: SimulationContext,
  state: MilitaryState,
  consider: Consider,
): void {
  for (const building of state.buildings.values()) {
    const guns = ctx.registry.buildings.get(building.type)?.guns;
    if (!guns || building.damagedAt !== null) continue;
    const ready = Math.max(state.now, building.activeFrom, building.nextFireAt ?? 0);
    let first: number | null = null;
    for (const enemy of state.armies.values()) {
      if (!isTargetFor(state, building, enemy)) continue;
      const from = Math.max(ready, enemy.leg.departureAt, enemy.engageableFrom);
      const at = firstContact(enemy.leg, standingAt(building.position, 0), guns.range, from);
      if (at !== null && (first === null || at < first)) first = at;
    }
    consider(first, RANK.guns, building.id, (at, log) => fireGuns(ctx, state, building, at, log));
  }
  for (const army of state.armies.values()) {
    const { bombard } = army;
    if (!bombard || army.battleId !== null) continue;
    consider(army.nextBombardAt ?? army.leg.arrivalAt, RANK.bombard, army.id, (at, log) =>
      volley(ctx, state, army, bombard, at, log),
    );
  }
}

/** Sends an army's guns against something, marching within reach first if need be. */
export function orderBombardment(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: Bombardment,
  now: number,
): void {
  const reach = gunReach(ctx, state, army, now);
  const point = aimPoint(state, army, target, now);
  if (reach === null || !point) throw new Error(`Army ${army.id} cannot bombard that`);
  const from = positionAt(army.leg, now);
  const distance = distanceBetween(from, point);
  const part = distance > 0 ? reach / distance : 0;
  const place = {
    x: point.x + (from.x - point.x) * part,
    y: point.y + (from.y - point.y) * part,
  };
  changeCourse(ctx, state, army, now, {
    leg: distance <= reach ? standingAt(from, now) : marchLeg(ctx, state, army, place, now),
    bombard: target,
  });
}

/** How far all the guns of an army reach: the range of the shortest. Null without any. */
export function gunReach(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  at: number,
): number | null {
  const ranges = Object.keys(army.units).flatMap((id) => {
    const range = ctx.registry.units.get(id)?.range;
    return range ? [range] : [];
  });
  if (ranges.length === 0) return null;
  return Math.min(...ranges) + effectsOf(ctx, state, army.ownerId, at).rangeBonus;
}

/** Where a bombardment is aimed; null if there is nothing left that the army may fire at. */
function aimPoint(
  state: MilitaryState,
  army: ArmyState,
  target: Bombardment,
  at: number,
): MapPoint | null {
  if (target.kind === 'building') {
    const building = state.buildings.get(target.id);
    return building && building.ownerId !== army.ownerId ? building.position : null;
  }
  if (target.kind === 'army') {
    const enemy = state.armies.get(target.id);
    if (!enemy || enemy.ownerId === army.ownerId || wonBeside(state, army, enemy.ownerId)) {
      return null;
    }
    return positionAt(enemy.leg, at);
  }
  const battle = state.battles.get(target.id);
  if (!battle || battle.completedAt !== null) return null;
  const owners = linesOf(state, battle, target.side).map((line) => line.army.ownerId);
  return owners.length > 0 && !owners.includes(army.ownerId) ? battle.location : null;
}

/** The fire of an army's artillery. Half of it goes over any screen. */
function artilleryOf(ctx: SimulationContext, army: ArmyState, dealt: number): Fire[] {
  return Object.entries(army.units).flatMap(([id, count]) => {
    const unit = ctx.registry.units.get(id);
    return unit?.range
      ? [
          {
            count,
            attack: unit.attack,
            flank: 0,
            overhead: 0.5,
            aimsAtArmour: false,
            dealt,
            assault: false,
          },
        ]
      : [];
  });
}

/** Loads shells and takes those for one volley. Returns the part of the guns that have them. */
function loadGuns(ctx: SimulationContext, state: MilitaryState, army: ArmyState, at: number) {
  resupply(ctx, state, army, at);
  const guns = Object.fromEntries(
    Object.entries(army.units).filter(([id]) => ctx.registry.units.get(id)?.range),
  );
  return spendSupplies(state, army, supplyNeed(ctx.registry, guns)).shells;
}

function volley(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  target: Bombardment,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const reach = gunReach(ctx, state, army, at);
  const point = aimPoint(state, army, target, at);
  const position = positionAt(army.leg, at);
  if (reach === null || !point || distanceBetween(position, point) > reach + THERE) {
    endBombardment(state, army);
    log.push({ type: 'bombardment_ended', at, armyId: army.id });
    return;
  }
  // Nobody is shot at under the protection of a truce. It waits until that is over.
  const enemy = target.kind === 'army' ? state.armies.get(target.id) : undefined;
  if (
    enemy &&
    enemy.battleId === null &&
    (enemy.engageableFrom > at || haveSafeConduct(army, enemy))
  ) {
    // A delivery is left alone until it has arrived, or been given another order.
    army.nextBombardAt = haveSafeConduct(army, enemy) ? enemy.leg.arrivalAt : enemy.engageableFrom;
    state.changedArmies.add(army.id);
    return;
  }
  army.nextBombardAt = at + ctx.registry.config.siege.bombardMinutes * MINUTE_MS;
  state.changedArmies.add(army.id);
  const loaded = loadGuns(ctx, state, army, at);
  if (loaded === 0) return; // It waits for shells.
  // Nobody who opens fire is protected by a truce.
  army.engageableFrom = Math.min(army.engageableFrom, at);

  if (target.kind === 'building') {
    const building = state.buildings.get(target.id)!;
    shellBuilding(ctx, state, army, building, loaded, at, log);
    return;
  }
  const fire = artilleryOf(ctx, army, loaded);
  if (target.kind === 'battle') {
    const battle = state.battles.get(target.id)!;
    shell(ctx, state, linesOf(state, battle, target.side), fire, at, { byArmyId: army.id }, log);
    return;
  }
  if (!enemy) return;
  shell(ctx, state, lineOf(state, enemy), fire, at, { byArmyId: army.id }, log);
  // A standing army whose own guns reach far enough fires one volley back.
  const answer = gunReach(ctx, state, enemy, at);
  const distance = distanceBetween(position, positionAt(enemy.leg, at));
  if (
    !state.armies.has(enemy.id) ||
    enemy.battleId !== null ||
    isMoving(enemy.leg, at) ||
    answer === null ||
    distance > answer + THERE
  ) {
    return;
  }
  const shells = loadGuns(ctx, state, enemy, at);
  if (shells === 0) return;
  const back = artilleryOf(ctx, enemy, shells);
  shell(ctx, state, lineOf(state, army), back, at, { byArmyId: enemy.id }, log);
}

function shellBuilding(
  ctx: SimulationContext,
  state: MilitaryState,
  army: ArmyState,
  building: BuildingState,
  loaded: number,
  at: number,
  log: MilitaryOccurrence[],
): void {
  let power = 0;
  for (const [id, n] of Object.entries(army.units)) {
    const unit = ctx.registry.units.get(id);
    if (unit?.range) power += n * unit.siegePower;
  }
  const damage = Math.floor(power * loaded * ctx.registry.config.siege.damageRate);
  if (damage === 0) return;
  building.health -= damage;
  building.damagedAt ??= at;
  const about = { at, armyId: army.id, buildingId: building.id };
  if (building.health <= 0) {
    removeBuilding(state, building.id);
    log.push({ type: 'building_destroyed', ...about, captured: {}, bombarded: true });
    return;
  }
  log.push({ type: 'building_damaged', ...about, health: building.health });
  // A garrison on the defensive goes after the guns.
  const manned = building.defensive && garrisonOf(ctx, building) ? mannedFrom(building) : null;
  if (manned !== null && manned <= at) deployGuards(ctx, state, building, army, at, log);
}

/** An army as a target: with its battle, if it is in one. */
function lineOf(state: MilitaryState, army: ArmyState) {
  const battle = army.battleId ? state.battles.get(army.battleId) : undefined;
  const p = battle?.participants.find((entry) => entry.armyId === army.id);
  return [{ army, p }];
}

type Line = ReturnType<typeof lineOf>[number];

/** Fires at armies, which take the losses, and may perish of them. */
function shell(
  ctx: SimulationContext,
  state: MilitaryState,
  lines: readonly Line[],
  fire: readonly Fire[],
  at: number,
  source: { byArmyId: string } | { buildingId: string },
  log: MilitaryOccurrence[],
): void {
  const combatants = lines.map(({ army, p }) => {
    const dugIn = p ? p.dugIn : hasDugIn(ctx, state, army, at);
    if (!p) healArmy(ctx, army, at);
    return combatantOf(army, false, situationOf(ctx, state, army, at, dugIn));
  });
  const damage = damageFrom(ctx.registry, fire, combatants);
  const battles = new Set<string>();
  lines.forEach(({ army, p }, i) => {
    const result = applyDamage(ctx.registry, combatants[i]!, damage[i]!);
    army.wounds = result.wounds;
    army.woundedAt = at;
    state.changedArmies.add(army.id);
    const about = { at, armyId: army.id, losses: result.losses };
    log.push(
      'byArmyId' in source
        ? { type: 'army_shelled', ...about, ...source }
        : { type: 'building_fired', ...about, ...source },
    );
    if (unitTotal(result.losses) === 0) return;
    if (p && army.battleId) {
      loseUnits(state, p, army, result.losses);
      battles.add(army.battleId);
    } else {
      army.units = subtractUnits(army.units, result.losses);
    }
    if (unitTotal(army.units) > 0) return;
    if (p && army.battleId) {
      p.status = 'destroyed';
      p.leftAt = at;
      log.push({ type: 'army_destroyed', battleId: army.battleId, at, armyId: army.id });
    }
    removeArmy(state, army.id);
  });
  for (const id of battles) {
    const battle = state.battles.get(id);
    if (battle) endIfDecided(ctx, state, battle, at, log);
  }
}

/** A watchtower or bunker fires at the nearest enemy within reach. */
function fireGuns(
  ctx: SimulationContext,
  state: MilitaryState,
  building: BuildingState,
  at: number,
  log: MilitaryOccurrence[],
): void {
  const guns = ctx.registry.buildings.get(building.type)!.guns!;
  building.nextFireAt = at + guns.everyMinutes * MINUTE_MS;
  state.changedBuildings.add(building.id);

  const distanceTo = (army: ArmyState) =>
    distanceBetween(building.position, positionAt(army.leg, at));
  if (guns.needsGarrison) {
    const inside = unitTotal(unitsIn(building, at)) > 0;
    const { coverRange } = ctx.registry.config.battle;
    const beside = [...state.armies.values()].some(
      (a) => a.ownerId === building.ownerId && distanceTo(a) <= coverRange,
    );
    if (!inside && !beside) return;
  }
  const [target] = [...state.armies.values()]
    .filter(
      (a) =>
        isTargetFor(state, building, a) &&
        a.engageableFrom <= at &&
        distanceTo(a) <= guns.range + THERE,
    )
    .sort((a, b) => distanceTo(a) - distanceTo(b) || (a.id < b.id ? -1 : 1));
  if (!target) return;
  if (guns.shells > 0) {
    const main = state.stores.get(building.ownerId);
    const depots = depotsAround(ctx, state, building.ownerId, [building.position], at);
    const source = [...depots, ...(main ? [main] : [])].find((s) => s.shells >= guns.shells);
    if (!source) return;
    source.shells -= guns.shells;
  }
  const fire: Fire = {
    count: 1,
    attack: guns.attack,
    flank: 0,
    overhead: 0,
    aimsAtArmour: false,
    dealt: 1,
    assault: false,
  };
  shell(ctx, state, lineOf(state, target), [fire], at, { buildingId: building.id }, log);
}
