import { amountMeeting, cropsOf, recipesFor, repairCost } from '@vanguard/game-engine';
import {
  MAX_BUILDING_NAME_LENGTH,
  type OwnedBuilding,
  type PublicBuilding,
} from '@vanguard/shared';
import { PayFrom } from '../components/PayFrom';
import { AmountList, AssetIcon } from '../components/Assets';
import { ArmyLink } from '../components/links';
import { OwnedBy } from '../components/PlayerName';
import { Timed } from '../components/Timed';
import { UnitSlots } from '../components/UnitSlots';
import { describeBoost, influencesOf, usefulBoosts } from '../game/abilities';
import { activityOf, attackersOf } from '../game/activity';
import { formatTile } from '../game/armies';
import { COINS } from '../game/bank';
import {
  contentsNow,
  estimateStored,
  formatHealth,
  healthOf,
  isStopped,
  totalOf,
} from '../game/contents';
import {
  assetName,
  buildingDefinition,
  buildingName,
  definitions,
  gradeName,
  researchName,
  resourceName,
  terrainName,
} from '../game/definitions';
import { formatAmounts, formatCompact, formatDuration, minutesToMs } from '../game/format';
import { effectsNow } from '../game/military';
import { populationSummary } from '../game/population';
import { capitalsOf, goodsIn, isFull, isServedBy, isWarehouse, suppliesAt } from '../game/stores';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useKnownTile } from '../state/useWorld';
import { Card } from '../ui/Card';
import { Action, EditableName, Group, Meter, Switch } from '../ui/controls';
import { Slot } from '../ui/Slot';
import { Production } from './Production';
import { ArmiesHere, Deposits } from './SelectionCard';
import { StoreLinks } from './StoreLinks';

/** A building: full details and orders for its owner, the public view for others. */
export function BuildingCard({ building }: { building: PublicBuilding }) {
  const { game, playerId, world } = usePlay();
  const { compact, deselect } = useUi();
  const { act } = useAct();
  const own = building.ownerId === playerId;
  const owned = game.ownBuildings.find((b) => b.id === building.id);
  const definition = buildingDefinition(building.buildingType);
  const type = buildingName(building.buildingType);
  const name = building.name ?? type;
  const canBeNamed = definition?.effects || definition?.storage || definition?.exhibits;
  useKnownTile(building);
  const terrain = world.terrainAt(building.x, building.y);
  const overheard = own ? undefined : game.intelligence.garrisons[building.id];
  return (
    <Card
      label="Selected building"
      compact={compact}
      picture={<AssetIcon id={building.buildingType} size={48} />}
      title={
        owned?.status === 'active' && canBeNamed ? (
          <EditableName
            name={name}
            value={building.name ?? ''}
            maxLength={MAX_BUILDING_NAME_LENGTH}
            placeholder={type}
            onSave={(n) => act(() => game.nameBuilding(building.id, n))}
          />
        ) : (
          name
        )
      }
      subtitle={
        <>
          {building.name && `${type} · `}
          <OwnedBy item={building} own={own} /> · {formatTile(building)}
        </>
      }
      status={
        <>
          <Condition building={building} />
          {compact && owned?.status === 'active' && <Doing building={owned} />}
        </>
      }
      onClose={deselect}
      actions={
        own ? owned && <OwnActions building={owned} /> : <RivalActions building={building} />
      }
    >
      {owned?.status === 'active' && <ActiveBuilding building={owned} />}
      {overheard && (
        <Group title="Inside, as your radio tower hears it">
          <UnitSlots units={overheard} />
        </Group>
      )}
      {(!own || building.status !== 'active') && definition && (
        <p className="muted">{definition.description}</p>
      )}
      <ArmiesHere tile={building} />
      <Deposits tile={building} />
      {terrain && <p className="muted">Stands on {terrainName(terrain).toLowerCase()}.</p>}
    </Card>
  );
}

/** Construction, damage and who is causing it: what matters before anything else. */
function Condition({ building }: { building: PublicBuilding }) {
  const { game, playerId } = usePlay();
  const attackers = attackersOf(game.armies, building.id);
  const own = building.ownerId === playerId;
  const hurt = building.damagedAt !== null || attackers.length > 0;
  if (building.status !== 'under_construction' && !hurt) return null;
  return (
    <>
      {building.status === 'under_construction' && (
        <Timed
          label="Under construction"
          startedAt={building.constructionStartedAt}
          completesAt={building.constructionCompletesAt}
        />
      )}
      {attackers.map((army) => (
        <p key={army.id} className="danger-text">
          Under attack by <ArmyLink army={army} />
        </p>
      ))}
      {hurt && (
        <div className="timed">
          <div className="timed-label">
            <span>{own && isStopped(building) ? 'Damaged, and out of work' : 'Condition'}</span>
            <span className="number">{building.damagedAt ? formatHealth(building) : '100%'}</span>
          </div>
          <Meter label="Condition" value={healthOf(building)} tone="danger" />
        </div>
      )}
      {building.repairStartedAt && building.repairCompletesAt && (
        <Timed
          label="Repairs"
          startedAt={building.repairStartedAt}
          completesAt={building.repairCompletesAt}
        />
      )}
      {own && building.damagedAt && !building.repairCompletesAt && (
        <RepairCost building={building} />
      )}
    </>
  );
}

/** In a line what it is doing, for a sheet that does not show the details yet. */
function Doing({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const activity = activityOf(building, game.research, useNow());
  return (
    <div className="timed">
      <span className={activity.attention ? 'warn' : 'muted'}>{activity.text}</span>
      {activity.progress !== undefined && (
        <Meter
          label={activity.text}
          value={activity.progress}
          tone={activity.attention ? 'warn' : 'info'}
        />
      )}
    </div>
  );
}

function repairsOf(
  building: PublicBuilding,
  purse: Readonly<Record<string, number>>,
): { cost: Record<string, number>; affordable: boolean } | null {
  const definition = buildingDefinition(building.buildingType);
  if (!definition || !building.damagedAt || building.repairCompletesAt) return null;
  const cost = repairCost(definitions, definition, building.health);
  return { cost, affordable: Object.entries(cost).every(([id, n]) => (purse[id] ?? 0) >= n) };
}

function RepairCost({ building }: { building: PublicBuilding }) {
  const { game } = usePlay();
  const repairs = repairsOf(building, game.purse);
  return (
    repairs && (
      <>
        <p className="with-icon">
          Repairs: <AmountList amounts={repairs.cost} balances={game.purse} />
          <span className="muted">
            {formatDuration(minutesToMs(definitions.config.construction.repairMinutes))}
          </span>
        </p>
        <PayFrom cost={repairs.cost} />
      </>
    )
  );
}

function RivalActions({ building }: { building: PublicBuilding }) {
  const { setDialog } = useUi();
  return (
    <Action
      icon="swords"
      label="Attack"
      tone="danger"
      onClick={() =>
        setDialog({ kind: 'mission', mission: { type: 'attack', buildingId: building.id } })
      }
    />
  );
}

/** What its owner can do with it, by what the building is able to. */
function OwnActions({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { setDialog, open, ship } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const definition = buildingDefinition(building.buildingType);
  const repairs = repairsOf(building, game.purse);
  const besieged = attackersOf(game.armies, building.id).length > 0;
  const active = building.status === 'active';
  const { goods, units } = contentsNow(building, now);
  const collects = active && !isWarehouse(building);
  const n = totalOf(units);
  return (
    <>
      {repairs && (
        <Action
          icon="repair"
          label="Repair"
          tone="primary"
          disabled={busy || besieged || !repairs.affordable}
          title={
            besieged
              ? 'Drive the attackers away first'
              : repairs.affordable
                ? undefined
                : 'Not enough resources'
          }
          onClick={() => act(() => game.repairBuilding(building.id))}
        />
      )}
      {collects && totalOf(goods) > 0 && (
        <Action
          icon="collect"
          label="Collect"
          tone="primary"
          title="Bring the goods to your main inventory"
          disabled={busy}
          onClick={() => act(() => game.collect(building.id))}
        />
      )}
      {active && n > 0 && (
        <Action
          icon="troops"
          label={definition?.garrison ? 'Send out' : 'Station'}
          tone="primary"
          onClick={() => setDialog({ kind: 'troops', from: { type: 'building', id: building.id } })}
        />
      )}
      {active && (definition?.storage || definition?.effects) && (
        <>
          <Action
            icon="convoy"
            label="Ship"
            title="Send goods from here"
            onClick={() => ship({ from: definition.storage ? building.id : '' })}
          />
          {definition.storage && !definition.storage.lootOnly && (
            <Action
              icon="stores"
              label="Fill"
              title="Send goods here"
              onClick={() => ship({ to: building.id })}
            />
          )}
        </>
      )}
      {active && definition?.research && (
        <Action icon="research" label="Research" onClick={() => open('research')} />
      )}
      {active && definition?.market && (
        <Action icon="trade" label="Market" onClick={() => open('trade', 'market')} />
      )}
      {active && definition?.bank && (
        <Action icon="stores" label="Accounts" onClick={() => open('trade', 'bank')} />
      )}
      {active && definition?.trading && (
        <Action icon="trade" label="Offers" onClick={() => open('trade', 'offers')} />
      )}
      {active && definition?.tradeOrders && (
        <Action
          icon="swap"
          label="Orders"
          title="Buy and sell by standing orders"
          onClick={() => setDialog({ kind: 'tradeOrders', buildingId: building.id })}
        />
      )}
      <Action
        icon="close"
        label={active ? 'Deconstruct' : 'Cancel'}
        title={
          besieged
            ? 'Drive the attackers away first'
            : active
              ? 'Take the building down for part of its materials'
              : 'Cancel the construction and get everything back'
        }
        tone="danger"
        disabled={besieged}
        onClick={() => setDialog({ kind: 'remove', buildingId: building.id })}
      />
    </>
  );
}

/** Each part appears when the building's definition calls for it, whatever its type. */
function ActiveBuilding({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const definition = buildingDefinition(building.buildingType);
  if (!definition) return null;
  // Goods and units only change with time in buildings that produce.
  const { goods, units } = contentsNow(building, 0);
  return (
    <>
      {building.production && <Output building={building} />}
      {recipesFor(definitions, building.buildingType).length > 0 && (
        <Production building={building} />
      )}
      {definition.storage && <Warehouse building={building} />}
      {definition.bank && <Vault building={building} />}
      {definition.exhibits && <Exhibition building={building} />}
      {definition.effects && <Capital capital={building} />}
      {definition.territory && !definition.territory.independent && (
        <Connection building={building} />
      )}
      {definition.housing && <Homes building={building} capacity={definition.housing.capacity} />}
      {definition.research && !isStopped(building) && (
        <Group
          title="Research"
          aside={<span className="number">{definition.research.pointsPerHour} points/h</span>}
        >
          <p className={game.research?.project ? undefined : 'warn'}>
            {game.research?.project
              ? `Working on ${researchName(game.research.project.researchId)}`
              : 'Without a project'}
          </p>
        </Group>
      )}
      {definition.housesBuilders && !isStopped(building) && (
        <p>
          Houses {definition.housesBuilders} more{' '}
          {definition.housesBuilders === 1 ? 'builder' : 'builders'}
          {definition.peopleRequired && `, while ${definition.peopleRequired} people can run it`}.
        </p>
      )}
      {!building.production && !definition.storage && totalOf(goods) > 0 && (
        <Group title="Finished goods">
          <GoodsSlots goods={goods} />
        </Group>
      )}
      <StoreLinks building={building} />
      {definition.garrison ? (
        <Garrison building={building} units={units} radius={definition.garrison.defensiveRadius} />
      ) : (
        totalOf(units) > 0 && (
          <Group title={definition.recovers ? 'Recovered' : 'Finished units'}>
            <UnitSlots units={units} />
          </Group>
        )
      )}
      <Influences building={building} />
    </>
  );
}

function GoodsSlots({
  goods,
  store,
}: {
  goods: Readonly<Record<string, number>>;
  /** The store they are in, if it is one. */
  store?: OwnedBuilding;
}) {
  const { showItem } = useUi();
  return (
    <div className="slot-grid">
      {Object.entries(goods)
        .filter(([, n]) => n > 0)
        .map(([id, n]) => (
          <Slot
            key={id}
            id={id}
            name={assetName(id)}
            count={n}
            limit={store?.itemLimits[id]}
            onClick={() => showItem(id, store?.id)}
          />
        ))}
    </div>
  );
}

/** What a mine, mill or farm gives, how full it is, and what a farm grows. */
function Output({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const now = useNow();
  const { busy, act } = useAct();
  const definition = buildingDefinition(building.buildingType);
  const p = building.production;
  if (!p) return null;
  const stored = estimateStored(building, now);
  const full = stored >= p.capacity;
  const crops = definition ? cropsOf(definition) : [];
  const seasonal = definition?.production?.seasonal;
  // Other crops from before, and seasonal harvests.
  const others = Object.fromEntries(
    Object.entries(contentsNow(building, now).goods).filter(([id, n]) => id !== p.assetId && n > 0),
  );
  const toFull = p.ratePerHour > 0 ? ((p.capacity - stored) / p.ratePerHour) * 3_600_000 : null;
  return (
    <Group
      title="Produces"
      aside={<span className="number">{p.ratePerHour.toLocaleString()}/h</span>}
      {...(seasonal && {
        hint: `Every ${seasonal.everyMonths} months also ${formatAmounts(seasonal.yields)}. Whatever has grown stays when you change what it grows.`,
      })}
    >
      <div className="gauge">
        <AssetIcon id={p.assetId} size={32} />
        <div>
          <div className="timed-label">
            <span>
              {resourceName(p.assetId)}
              {building.deposit &&
                `, ${gradeName(building.deposit.abundanceGradeId).toLowerCase()} deposit`}
            </span>
            <span className="number">
              {stored.toLocaleString()}/{p.capacity.toLocaleString()}
            </span>
          </div>
          <Meter label="Storage" value={stored / p.capacity} tone={full ? 'warn' : 'good'} />
          <small className={full || isStopped(building) ? 'warn' : 'muted'}>
            {isStopped(building)
              ? 'Stopped until it is repaired'
              : full
                ? 'Full: it has stopped'
                : toFull !== null && `Full in ${formatDuration(toFull)}`}
          </small>
        </div>
      </div>
      {totalOf(others) > 0 && (
        <p className="with-icon">
          Also holds <AmountList amounts={others} />
        </p>
      )}
      {crops.length > 0 && (
        <div className="slot-grid" role="group" aria-label="Grows">
          {crops.map((id) => (
            <Slot
              key={id}
              id={id}
              name={resourceName(id)}
              selected={id === p.assetId}
              disabled={busy}
              hint={`Grow ${resourceName(id).toLowerCase()}`}
              onClick={() => id !== p.assetId && act(() => game.setCrop(building.id, id))}
            />
          ))}
        </div>
      )}
    </Group>
  );
}

/** The coins in a bank, and whether they can be reached. */
function Vault({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const account = game.bank?.accounts.find((a) => a.building?.id === building.id);
  if (!account) return null;
  const { balance, limit, frozen, paying } = account;
  return (
    <Group
      title="Coins"
      hint={`Whoever damages this bank takes coins, up to ${definitions.config.money.raidPercent}% by the time it is destroyed. What is left then is lost.`}
      aside={
        <span className="number">
          {balance.toLocaleString()}/{formatCompact(limit)}
        </span>
      }
    >
      <Meter label="Coins" value={balance / limit} tone={balance >= limit ? 'warn' : 'normal'} />
      {frozen && (
        <p className="danger-text">Frozen: nothing goes in or out until it is safe and repaired.</p>
      )}
      {paying && !frozen && <p className="muted">Everything you buy is paid from here.</p>}
    </Group>
  );
}

function Warehouse({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const { storage, recycles } = buildingDefinition(building.buildingType) ?? {};
  if (!storage) return null;
  const used = storage.capacity - (building.freeSpace ?? 0);
  const goods = goodsIn(building);
  const trophies = game.trophies.filter((t) => t.buildingId === building.id);
  const set = (settings: { autoCollect?: boolean; autoSupply?: boolean }) =>
    act(() => game.setLogistics(building.id, settings));
  return (
    <>
      <Group
        title="Stock"
        hint={`With goods that are on their way here. ${
          recycles
            ? `It destroys ${recycles.perHour.toLocaleString()} things an hour, and finds a coin in ${recycles.coinChancePercent}% of them. Nothing in it is used for anything, but you can still take it out.`
            : storage.lootOnly
              ? 'What you loot or plunder comes here by itself. You can take it out, but put nothing in.'
              : storage.collects || storage.supplies
                ? 'While damaged it does nothing by itself, but its goods can still be used.'
                : 'Goods only come and go by hand or by convoy.'
        }`}
        aside={
          <span className="number">
            {used.toLocaleString()}/{storage.capacity.toLocaleString()}
          </span>
        }
      >
        <Meter
          label="Stock"
          value={used / storage.capacity}
          tone={used >= storage.capacity ? 'warn' : 'normal'}
        />
        {Object.keys(goods).length > 0 && <GoodsSlots goods={goods} store={building} />}
        {recycles && totalOf(goods) > 0 && (
          <p className={building.damagedAt ? 'warn' : 'muted'}>
            {building.damagedAt
              ? 'Stopped until it is repaired'
              : `Empty in ${formatDuration((totalOf(goods) / recycles.perHour) * 3_600_000)}`}
          </p>
        )}
        {trophies.length > 0 && (
          <p>
            {trophies.length} {trophies.length === 1 ? 'trophy' : 'trophies'}
          </p>
        )}
      </Group>
      {storage.collects && (
        <Switch
          label="Collects"
          detail={`From buildings within ${storage.radius} tiles every game hour, until ${definitions.config.offlineCollectionHours} real hours after you leave`}
          checked={building.autoCollect}
          disabled={busy}
          onChange={(autoCollect) => set({ autoCollect })}
        />
      )}
      {storage.supplies && (
        <Switch
          label="Supplies"
          detail={`Buildings within ${storage.radius} tiles`}
          checked={building.autoSupply}
          disabled={busy}
          onChange={(autoSupply) => set({ autoSupply })}
        />
      )}
    </>
  );
}

/** Trophies on display, and those that could be: press one to move it. */
function Exhibition({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  const exhibits = buildingDefinition(building.buildingType)?.exhibits;
  if (!exhibits) return null;
  const shown = game.trophies.filter((t) => t.buildingId === building.id);
  const stored = game.trophies.filter((t) => t.buildingId === null);
  const income = Object.fromEntries(
    Object.entries(exhibits.incomePerDayEach).map(([id, n]) => [id, n * shown.length]),
  );
  const served = capitalsOf(game.ownBuildings).some((c) => isServedBy(c, building));
  const move = (id: string, direction: 'in' | 'out') =>
    act(() => game.moveStock(building.id, { direction, goods: {}, trophyIds: [id] }));
  const full = shown.length >= exhibits.capacity;
  return (
    <>
      <Group
        title="On display"
        aside={
          <span className="number">
            {shown.length}/{exhibits.capacity}
          </span>
        }
        hint="Whoever destroys it takes them all. Trophies can be brought and taken while one of your capitals reaches it."
      >
        {shown.length > 0 && <p className="gain">{formatAmounts(income)} a day</p>}
        <div className="slot-grid">
          {shown.map((t) => (
            <Slot
              key={t.instanceId}
              id={t.assetId}
              name={t.battleName}
              disabled={busy || !served}
              hint={`Take back: ${t.summary}`}
              onClick={() => move(t.instanceId, 'out')}
            />
          ))}
        </div>
        {shown.length === 0 && <p className="muted">Nothing yet.</p>}
      </Group>
      {stored.length > 0 && (
        <Group title="In your inventory">
          {!served && (
            <p className="warn">None of your capitals reaches it, so nothing can be brought.</p>
          )}
          <div className="slot-grid">
            {stored.map((t) => (
              <Slot
                key={t.instanceId}
                id={t.assetId}
                name={t.battleName}
                disabled={busy || !served || full}
                hint={`Put on display: ${t.summary}`}
                onClick={() => move(t.instanceId, 'in')}
              />
            ))}
          </div>
        </Group>
      )}
      {stored.length + shown.length === 0 && (
        <p className="muted">Every battle you win brings you a trophy.</p>
      )}
    </>
  );
}

function Capital({ capital }: { capital: OwnedBuilding }) {
  const { game } = usePlay();
  const definition = buildingDefinition(capital.buildingType);
  const { inventoryRadius = 0, supportRadius = 0, defenceBonusPercent } = definition?.effects ?? {};
  const { people, room, foodPerHour } = populationSummary(game.ownBuildings);
  const lost = Object.keys(definition?.incomePerDay ?? {})
    .filter((id) => id !== COINS && isFull(game.stores, id))
    .map((id) => assetName(id).toLowerCase());
  return (
    <Group
      title="Region"
      hint={`You can move goods by hand between your main inventory and stores within ${inventoryRadius} tiles. Your armies within ${supportRadius} tiles take less damage, as if they were ${defenceBonusPercent}% stronger. Other players cannot build inside your borders.`}
    >
      <ul className="facts">
        {definition?.incomePerDay && (
          <li>
            <span>Income each day</span>
            <AmountList amounts={definition.incomePerDay} />
          </li>
        )}
        {lost.length > 0 && (
          <li className="warn">
            The main inventory is full of {lost.join(', ')}, so that income is lost.
          </li>
        )}
        <li>
          <span>People</span>
          <span className="number">
            {people}/{room}
          </span>
        </li>
        <li>
          <span>Food they eat</span>
          <span className="number">{foodPerHour}/h</span>
        </li>
      </ul>
    </Group>
  );
}

/** Whether an outpost holds land. Damage stops it, and so does a gap in the chain to a capital. */
function Connection({ building }: { building: OwnedBuilding }) {
  const { game, playerId } = usePlay();
  if (isStopped(building)) return <p className="warn">Holds no land until it is repaired.</p>;
  return game.land.ownerAt(building)?.id === playerId ? (
    <p>Connected to a capital: it extends your land.</p>
  ) : (
    <p className="warn">
      Not connected to your land, so it holds none. Build outposts in between, each inside your
      borders.
    </p>
  );
}

/** The people in a house, and whether there is food for them. */
function Homes({ building, capacity }: { building: OwnedBuilding; capacity: number }) {
  const { game } = usePlay();
  const { foodPerHour } = populationSummary(game.ownBuildings);
  const stored = amountMeeting(
    definitions,
    definitions.config.population.eats,
    suppliesAt(game.balances, game.ownBuildings, building),
  );
  return (
    <Group
      title="Home to"
      aside={
        <span className="number">
          {building.population}/{capacity} people
        </span>
      }
      hint="People eat anything that counts as food: from warehouses that supply this house, your inventory and then your farms, or from the store that it draws from and then your farms. Fed houses fill up, hungry ones empty. Nobody moves into a damaged house."
    >
      <Meter label="People" value={building.population / capacity} tone="good" />
      <p className={stored < foodPerHour ? 'warn' : 'muted'}>
        {stored.toLocaleString()} food in reach. All your people eat {foodPerHour} an hour.
      </p>
    </Group>
  );
}

function Garrison({
  building,
  units,
  radius,
}: {
  building: OwnedBuilding;
  units: Readonly<Record<string, number>>;
  /** How far it can attack by itself, in tiles; null if it cannot. */
  radius: number | null;
}) {
  const { game } = usePlay();
  const { busy, act } = useAct();
  return (
    <>
      <Group
        title="Garrison"
        aside={<span className="number">{totalOf(units).toLocaleString()} units</span>}
        hint="The units inside come out and fight when this building is attacked."
      >
        <UnitSlots units={units} empty="Nobody is stationed here." />
      </Group>
      {radius !== null && (
        <Switch
          label="Attack enemies who come close"
          detail={`Within ${radius} tiles`}
          checked={building.defensive}
          disabled={busy}
          onChange={(defensive) => act(() => game.setDefensive(building.id, defensive))}
        />
      )}
    </>
  );
}

/** What it does to those around it, and what they do for it. */
function Influences({ building }: { building: OwnedBuilding }) {
  const { game } = usePlay();
  const now = useNow();
  const definition = buildingDefinition(building.buildingType);
  if (!definition) return null;
  const lines = influencesOf(definition, effectsNow(game.research, now));
  const boosts = usefulBoosts(building, definition);
  const { upkeep } = definition;
  const left = building.supplied ? Date.parse(building.supplied.until) - now : 0;
  if (lines.length + boosts.length === 0) return null;
  return (
    <Group title="Influence">
      {boosts.map((b) => (
        <p key={`${b.sourceType}:${b.stat}`} className="gain">
          {describeBoost(b)}
        </p>
      ))}
      {lines.length > 0 && (
        <ul className="bullets">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {lines.length > 0 && building.damagedAt && !definition.worksWhileDamaged && (
        <p className="warn">It does nothing until it is repaired.</p>
      )}
      {upkeep &&
        !building.damagedAt &&
        (left > 0 ? (
          <p className="gain">Running, with enough for {formatDuration(left)}</p>
        ) : (
          <p className="warn">
            Not running. It starts at the next full hour if your inventory or a warehouse that
            supplies it has {formatAmounts(upkeep)}.
          </p>
        ))}
    </Group>
  );
}
