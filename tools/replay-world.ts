/**
 * Plays a copy of a world on for some game days, with orders from its players,
 * and writes down everything that it has come to. Nothing in it is left to
 * chance, so two versions of the code that follow the same rules give the same
 * file (spec 24.3). That is how a change of the structure is checked.
 *
 *   tsx tools/replay-world.ts <file> [--hours 72] [--seed 1] [--crash] [--quiet]
 *
 * With --crash the server dies now and then, before it has saved what the world did
 * by itself. That must make no difference to the world, apart from ids.
 *
 * DATABASE_URL must name a copy with "replay" in its name: it is used up.
 * Compare two files with `diff`.
 */
import crypto from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    hours: { type: 'string', default: '72' },
    seed: { type: 'string', default: '1' },
    crash: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
  },
});
const [file] = positionals;
const url = process.env.DATABASE_URL ?? '';
if (!file || !new URL(url).pathname.includes('replay')) {
  throw new Error('Give a file to write, and a DATABASE_URL with "replay" in its name');
}

/** The same numbers every time. Each purpose has its own, so that they do not disturb each other. */
function numbers(seed: number): (below: number) => number {
  let state = (seed * 48_271 + 11) % 2_147_483_647;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return Math.floor((state / 2_147_483_647) * below);
  };
}
let uuids = 0;
const luck = numbers(99);
Object.assign(crypto, {
  randomUUID: () => {
    const n = (++uuids).toString(16).padStart(12, '0');
    return `ffffffff-0000-4000-8000-${n}`;
  },
  randomInt: (max: number) => luck(max),
});
syncBuiltinESMExports();

// Only now, so that they get the numbers from above.
const { createDatabase } = await import('@vanguard/db');
const { loadDefaultDefinitions } = await import('@vanguard/game-engine');
const from = (path: string) => import(`../apps/server/src/${path}.ts`);
const { processDueTimers } = await from('scheduler/processor');
const { TimerDesk } = await from('scheduler/desk');
const { WorldMemory, attachMemory, memoryOf } = await from('world/memory');
const { WorldQueue, readWorld, saveWorld } = await from('world/queue');
const { LiveChannel } = await from('realtime/live');
const { findWorldByKey } = await from('world/service');
const { advanceMarket } = await from('market/prices');

const connection = createDatabase(url);
const { db } = connection;
// Ids that the database gives are the same every time as well.
await db.execute(sql`create sequence if not exists replay_ids`);
for (const { name } of await db.execute<{ name: string }>(sql`
  select c.table_name as name from information_schema.columns c
  where c.table_schema = 'public' and c.column_default = 'gen_random_uuid()'`)) {
  const q = (text: string) => sql.raw(text);
  await db.execute(q(`create sequence if not exists "replay_${name}"`));
  await db.execute(
    q(`alter table "${name}" alter column id set default
       md5('${name}' || nextval('replay_${name}'))::uuid`),
  );
}

// From the moment that the copy has reached, however long ago it was made.
const [moment] = await db.execute<{ at: string }>(sql`
  select (c.anchor_real_time + make_interval(secs =>
    extract(epoch from w.military_updated_at - c.anchor_game_time) / c.speed_multiplier)) as at
  from game_clocks c join worlds w on w.id = c.world_id`);
let now = new Date(Math.ceil(new Date(moment!.at).getTime() / 1000) * 1000);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the modules are loaded late
const ctx: any = {
  db,
  definitions: loadDefaultDefinitions(),
  wallClock: { now: () => now },
  queue: new WorldQueue(),
  live: new LiveChannel(),
  memory: new WorldMemory(),
  land: new Map(),
  savesLater: true,
  timers: new TimerDesk(),
};
ctx.timers.onFailure = (error: unknown) => {
  throw error;
};
attachMemory(db, () => ctx.memory);
// The same names that the database gives above.
const named = new Map<string, number>();
ctx.memory.newId = (table: string) => {
  const n = (named.get(table) ?? 0) + 1;
  named.set(table, n);
  const text = crypto.createHash('md5').update(`${table}${n}`).digest('hex');
  return text.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
};
const world = await findWorldByKey(db, 'alpha-world');
// Nobody is away: what follows from that is the same for both.
await db.execute(sql`delete from player_absences`);
const [clock] = await db.execute<{ speed: number }>(
  sql`select speed_multiplier as speed from game_clocks`,
);

const any = numbers(Number(options.seed));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
type Row = any;
const pick = <T>(list: readonly T[]): T | undefined => list[any(list.length)];
const log: string[] = [];
const messages: string[] = [];
ctx.live.subscribe((m: { event: string; payload: { message?: string } }) => {
  if (m.event === 'player.notification') messages.push(m.payload.message ?? '');
});

const modules = {
  collection: await from('buildings/collection'),
  construction: await from('buildings/construction'),
  jobs: await from('buildings/jobs'),
  damage: await from('buildings/damage'),
  transfers: await from('buildings/transfers'),
  destruction: await from('buildings/destruction'),
  research: await from('research/service'),
  convoys: await from('logistics/convoys'),
  stock: await from('logistics/stock'),
  market: await from('market/service'),
  trade: await from('trade/service'),
  orders: await from('armies/orders'),
  units: await from('armies/units'),
};

/** One order of some player, chosen by lot. It may well be refused. */
async function giveOrder(): Promise<unknown> {
  const all: { buildings: Row[]; armies: Row[]; convoys: Row[] } = await readWorld(ctx, () => {
    const memory = memoryOf(db);
    const byId = (a: Row, b: Row) => (a.id < b.id ? -1 : 1);
    return Promise.resolve({
      buildings: memory.buildings
        .all()
        .filter((b: Row) => b.status !== 'destroyed')
        .sort(byId),
      armies: memory.armies.all().sort(byId),
      convoys: memory.convoys.all().sort(byId),
    });
  });
  const players = [...new Set(all.buildings.map((b) => b.ownerPlayerId))].sort() as string[];
  const me = pick(players)!;
  const mine = all.buildings.filter((b) => b.ownerPlayerId === me);
  const own = (test: (type: string) => boolean) => mine.filter((b) => test(b.buildingType));
  const stores = own((t) => /warehouse|storage_hut|fulfillment|capital|keep/.test(t));
  const army = pick(all.armies.filter((a) => a.ownerPlayerId === me));
  const foreign = pick(all.buildings.filter((b) => b.ownerPlayerId !== me));
  const goods = ['iron', 'wood', 'copper', 'fuel', 'crude_oil', 'ammunition', 'potatoes'];
  const good = pick(goods)!;
  const amount = 1 + any(4000);
  const m = modules;
  const kind = any(20);
  switch (kind) {
    case 0:
    case 1:
      return m.collection.collectFromAllBuildings(ctx, world, me);
    case 2:
      return m.collection.collectFromBuilding(ctx, world, me, pick(mine)!.id);
    case 3:
    case 4:
      return m.construction.constructBuilding(ctx, world, me, {
        buildingType: pick(['mine', 'lumbermill', 'warehouse', 'house', 'factory', 'farm'])!,
        x: any(world.width),
        y: any(world.height),
      });
    case 5: {
      const recipe = pick(['ammunition', 'fuel_efficient', 'explosives', 'shells', null]);
      const maker = pick(own((t) => /factory|refinery/.test(t)));
      return maker && m.jobs.setRecipe(ctx, world, me, maker.id, recipe);
    }
    case 6: {
      const barracks = pick(own((t) => /barracks|factory/.test(t)));
      const recipeId = pick(['infantry', 'cavalry', 'tank'])!;
      const quantity = 1 + any(5);
      return barracks && m.jobs.startJob(ctx, world, me, barracks.id, { recipeId, quantity });
    }
    case 7:
    case 8: {
      const direction = pick(['in', 'out'])!;
      const store = pick(stores);
      const request = { direction, goods: { [good]: amount }, trophyIds: [] };
      return store && m.stock.moveStock(ctx, world, me, store.id, request);
    }
    case 9:
    case 10:
      return m.market.placeOrder(ctx, world, me, {
        side: pick(['buy', 'sell'])!,
        assetId: good,
        quantity: 1 + any(900),
        warehouseId: null,
      });
    case 11: {
      const studies = [...ctx.definitions.research.keys()].sort();
      return m.research.startResearch(ctx, world, me, pick(studies)!);
    }
    case 12: {
      const [a, b] = [pick(stores), pick(stores)];
      const request = { fromBuildingId: a?.id, toBuildingId: b?.id, goods: { [good]: amount } };
      return a && m.convoys.sendConvoy(ctx, world, me, { ...request, trophyIds: [] });
    }
    case 13:
      return (
        army &&
        m.orders.moveArmy(ctx, world, me, army.id, { x: any(world.width), y: any(world.height) })
      );
    case 14:
    case 15:
      return army && m.orders.attackBuilding(ctx, world, me, army.id, foreign!.id);
    case 16: {
      const target = pick(all.armies.filter((a) => a.ownerPlayerId !== me));
      return army && target && m.orders.pursueArmy(ctx, world, me, army.id, target.id);
    }
    case 17: {
      const hurt = pick(mine.filter((b) => b.damagedAt));
      return hurt && m.damage.repairBuilding(ctx, world, me, hurt.id);
    }
    case 18: {
      const convoy = pick(all.convoys.filter((c) => c.ownerPlayerId !== me));
      return army && convoy && m.orders.raidConvoy(ctx, world, me, army.id, convoy.id);
    }
    default: {
      const garrison = pick(own((t) => /barracks/.test(t)));
      const from = { type: 'building', id: garrison?.id };
      return garrison && m.units.createArmy?.(ctx, world, me, { from, units: { infantry: 1 } });
    }
  }
}

const describe = (value: unknown): string => {
  const text = JSON.stringify(value) ?? 'nothing';
  return text.length > 200 ? `${crypto.createHash('md5').update(text).digest('hex')}` : text;
};
const startedAt = performance.now();
const hours = Number(options.hours);
const accident = numbers(7);
let crashes = 0;
/** Several times an hour, so that orders fall between the events of the world. */
const STEPS = 4;
for (let step = 0; step < hours * STEPS; step++) {
  now = new Date(now.getTime() + 3_600_000 / clock!.speed / STEPS);
  if (options.crash) {
    // In the middle of it, and it all begins again from what was saved.
    await processDueTimers(ctx, world.id, { maxTimers: accident(20) });
    if (ctx.memory.hasUnsaved) crashes++;
    ctx.memory.forget();
  }
  await processDueTimers(ctx, world.id, { maxTimers: 100_000 });
  await advanceMarket(ctx, world);
  let outcome: string;
  try {
    outcome = describe(await giveOrder());
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    if (!code || !/^[A-Z_]+$/.test(code)) throw error;
    outcome = `${code}: ${message}`;
  }
  log.push(`${step}: ${outcome}`);
  if (!options.quiet && step % (12 * STEPS) === 0) console.log('hour', step / STEPS);
}
const seconds = (performance.now() - startedAt) / 1000;
await saveWorld(ctx);

const lines = [...log, '', 'messages', ...messages];
const dump = async (title: string, query: string) => {
  const rows = await db.execute<{ row: unknown }>(sql.raw(query));
  lines.push('', title, ...rows.map(({ row }) => JSON.stringify(row)));
};
const all = (table: string, without: string, where = 'true') =>
  dump(
    table,
    `select to_jsonb(t) - array[${without}]::text[] as row from ${table} t where ${where}
     order by (to_jsonb(t) - array[${without}]::text[])::text`,
  );
await all('asset_balances', `'id'`, 'quantity > 0');
await all('buildings', `'created_at','asset_instance_id'`);
await all('armies', `'created_at'`);
await all('convoys', `'created_at'`);
await all('battles', `'created_at'`);
await all('battle_participants', `'id'`);
await all('battle_rounds', `'id','created_at'`);
await all('player_research', `'id','created_at'`);
await all('bank_accounts', `'created_at','opened_at'`);
await all('asset_instances', `'created_at'`, `status = 'active'`);
await all('worlds', `'created_at'`);
await dump(
  'jobs',
  `select jsonb_build_array(building_id, recipe_id, quantity, outputs, started_at, completes_at) as row
   from production_jobs where status = 'in_progress' order by building_id`,
);
writeFileSync(file, lines.join('\n'));
if (options.crash) console.log(`Lost something ${crashes} times`);
console.log(`${hours} game hours in ${seconds.toFixed(1)} s`);
await connection.close();
