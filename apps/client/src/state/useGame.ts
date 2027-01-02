import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameClock, Timeline } from '@vanguard/game-engine';
import {
  AUTOMATIC,
  type RemovalResponse,
  type AreaRequest,
  type AreaUpdate,
  type CatchUpState,
  type ClaimsResponse,
  type GoodsSource,
  type AcceptTradeRequest,
  type Army,
  type ArmyStance,
  type BombardmentTarget,
  type AssetBalances,
  type BankResponse,
  type BankTransferRequest,
  type Battle,
  type ClockState,
  type ClockTimeline,
  type CollectResponse,
  type ConstructBuildingRequest,
  type Convoy,
  type ConvoyListResponse,
  type ConvoyScheduleRequest,
  type CreateArmyRequest,
  type CreateTradeRequest,
  type IntelligenceResponse,
  type JoinBattleRequest,
  type BuyMaterials,
  type CreateTradeOrderRequest,
  type TradeOrder,
  type MarketResponse,
  type MarketOrderRequest,
  type MoveArmyRequest,
  type MoveStockRequest,
  type OwnedBuilding,
  type PublicBuilding,
  type RealtimeEvent,
  type ResearchResponse,
  type SendConvoyRequest,
  type SettlementBlock,
  type SetLinksRequest,
  type SetLogisticsRequest,
  type StartJobRequest,
  type Trade,
  type TransferArmyUnitsRequest,
  type TransferUnitsRequest,
} from '@vanguard/shared';
import * as armyApi from '../api/armies';
import * as bankApi from '../api/bank';
import * as battleApi from '../api/battles';
import * as gameApi from '../api/game';
import * as logisticsApi from '../api/logistics';
import * as tradeApi from '../api/trades';
import { fetchClaims, fetchTimeline } from '../api/world';
import { attackersOf } from '../game/activity';
import { COINS, spendable } from '../game/bank';
import { assetName, buildingDefinition } from '../game/definitions';
import { formatAmounts } from '../game/format';
import { everythingIn, payingStore, storesOf, type Store } from '../game/stores';
import { trophiesIn, type Trophy } from '../game/trophies';
import type { Land } from '../game/map/land';
import { applyUpdate, NOTHING_AROUND, type Surroundings } from '../game/surroundings';
import { useOwnBuildings } from './ownBuildings';
import { useBattles } from './useBattles';
import { useRealtime, type ConnectionStatus } from '../sockets/useRealtime';
import { usePinnedResources, type PinnedResources } from './usePinnedResources';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}
export type ToastKind = 'info' | 'error';

const HEARD_WHILE_CATCHING_UP: readonly RealtimeEvent['event'][] = [
  'session.ready',
  'world.catchup.changed',
  'world.clock.changed',
];

/** Live game state for the logged-in player, plus the commands they can give. */
export interface GameState {
  connection: ConnectionStatus;
  /** Set while the world catches up on what happened while the server was away. */
  catchingUp: CatchUpState | null;
  /** Null until the first synchronisation with the server. */
  clock: GameClock | null;
  /** The server's real time (ms) is this much ahead of `performance.now()`. */
  realTimeOffset: number;
  /** Tells when things happened in the real world. Null until loaded. */
  timeline: Timeline | null;
  /** The main inventory. */
  balances: AssetBalances;
  /** The main inventory and every warehouse, with what is in them. */
  stores: readonly Store[];
  /** The player's accounts; null until loaded. */
  bank: BankResponse | null;
  /** The coins that can be spent: those in the accounts that pay, unless they are frozen. */
  coins: number;
  /** All goods, in the main inventory and every warehouse. */
  holdings: AssetBalances;
  /** The store that orders take their goods from, or every store. */
  goodsFrom: GoodsSource;
  /**
   * What construction, repairs and research can be paid with: the goods in the
   * store that is chosen, or in all of them, and the coins that can be spent.
   */
  purse: AssetBalances;
  /**
   * The player's own buildings, and those of others in the area on screen
   * (spec 21.1), as anybody sees them.
   */
  worldBuildings: readonly PublicBuilding[];
  /** Settlements of others, for looking from far away. */
  settlements: readonly SettlementBlock[];
  /** What everybody knows about the whole world, for placing buildings. */
  claims: ClaimsResponse;
  /** Whose land is whose, in the whole world. */
  land: Land;
  /** Says which area is on screen. */
  watch: (area: Omit<AreaRequest, 'fresh'>) => void;
  ownBuildings: readonly OwnedBuilding[];
  freeConstructions: readonly string[];
  /** Null until loaded. */
  research: ResearchResponse | null;
  /**
   * The player's own, for which `units` is set, and those of others on screen or
   * on their way to the player's buildings.
   */
  armies: readonly Army[];
  /** The player's own, and those of others on screen without what they carry. */
  convoys: readonly Convoy[];
  /** The player's convoys that leave by themselves. */
  schedules: ConvoyListResponse['schedules'];
  /** How many convoys the player can have; every schedule counts as one. Null until loaded. */
  convoyLimit: number | null;
  /** What the player's radio towers know about others. */
  intelligence: IntelligenceResponse;
  /** What the server takes of the money in every market order, in percent. */
  marketTaxPercent: number;
  /** What the market trades in. */
  market: MarketResponse['listings'];
  /** Goes up whenever prices moved by themselves, so that charts know when to reload. */
  marketSteps: number;
  /** Battles in progress, then finished ones of anyone, newest first. */
  battles: readonly Battle[];
  /** The player's own, the latest first. */
  trophies: readonly Trophy[];
  /** Open offers to and from the player and all open listings, then the last closed ones. */
  trades: readonly Trade[];
  /** The standing orders of the player's trading posts. */
  tradeOrders: readonly TradeOrder[];
  /** Everything is paid from this account from now on. */
  /** Or `AUTOMATIC`. */
  chooseAccount: (accountId: string) => Promise<void>;
  chooseGoodsSource: (goodsFrom: GoodsSource) => Promise<void>;
  transferMoney: (request: BankTransferRequest) => Promise<void>;
  sendOffer: (request: CreateTradeRequest) => Promise<void>;
  acceptOffer: (tradeId: string, request: AcceptTradeRequest) => Promise<void>;
  closeOffer: (tradeId: string, how: 'cancel' | 'decline') => Promise<void>;
  addTradeOrder: (request: CreateTradeOrderRequest) => Promise<void>;
  removeTradeOrder: (orderId: string) => Promise<void>;
  pinned: PinnedResources;
  /** Whether the player has cleared the grave of a battle from their map. */
  isHonored: (battle: Battle) => boolean;
  honorGrave: (battleId: string) => Promise<void>;
  toasts: readonly Toast[];
  notify: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  build: (request: ConstructBuildingRequest) => Promise<void>;
  collect: (buildingId: string) => Promise<void>;
  collectAll: () => Promise<void>;
  nameBuilding: (buildingId: string, name: string) => Promise<void>;
  repairBuilding: (buildingId: string) => Promise<void>;
  /** Cancels a construction, or takes a finished building down. */
  removeBuilding: (buildingId: string, how: 'cancel' | 'dismantle') => Promise<RemovalResponse>;
  /** Whether the units inside attack enemies who come close. */
  setDefensive: (buildingId: string, defensive: boolean) => Promise<void>;
  startJob: (buildingId: string, request: StartJobRequest) => Promise<void>;
  /** What a continuous building makes from now on; null to stop it. */
  setRecipe: (buildingId: string, recipeId: string | null) => Promise<void>;
  /** What a farm grows from now on. */
  setCrop: (buildingId: string, cropId: string) => Promise<void>;
  setLogistics: (warehouseId: string, settings: SetLogisticsRequest) => Promise<void>;
  moveStock: (warehouseId: string, request: MoveStockRequest) => Promise<void>;
  /** The stores that a building delivers to and draws from. */
  setLinks: (buildingId: string, links: SetLinksRequest) => Promise<void>;
  sendConvoy: (request: SendConvoyRequest) => Promise<void>;
  /** Null for a new one. */
  saveSchedule: (id: string | null, request: ConvoyScheduleRequest) => Promise<void>;
  deleteSchedule: (id: string) => Promise<void>;
  escortConvoy: (armyId: string, convoyId: string) => Promise<void>;
  /** Returns the coins that were paid, by either side. */
  placeOrder: (request: MarketOrderRequest) => Promise<number>;
  raidConvoy: (armyId: string, convoyId: string) => Promise<void>;
  setRaiding: (armyId: string, raiding: boolean) => Promise<void>;
  transferUnits: (buildingId: string, request: TransferUnitsRequest) => Promise<void>;
  startResearch: (researchId: string, buy?: BuyMaterials) => Promise<void>;
  /** Returns the id of the new army. */
  createArmy: (request: CreateArmyRequest) => Promise<string>;
  transferArmyUnits: (request: TransferArmyUnitsRequest) => Promise<void>;
  /** An empty name asks for a random one. */
  nameArmy: (armyId: string, name: string) => Promise<void>;
  moveArmy: (armyId: string, destination: MoveArmyRequest) => Promise<void>;
  /** Sends an army into an own building. */
  stationArmy: (armyId: string, buildingId: string) => Promise<void>;
  attackBuilding: (armyId: string, buildingId: string) => Promise<void>;
  stopArmy: (armyId: string) => Promise<void>;
  setArmyStance: (armyId: string, stance: ArmyStance) => Promise<void>;
  bombardArmy: (armyId: string, target: BombardmentTarget) => Promise<void>;
  pursueArmy: (armyId: string, targetArmyId: string) => Promise<void>;
  joinBattle: (battleId: string, request: JoinBattleRequest) => Promise<void>;
}

const NO_CLAIMS: ClaimsResponse = { standing: {} };
const NO_CONVOYS: readonly Convoy[] = [];
const TOAST_MS = 5_000;
/** Armies and convoys come and go within reach of a radio tower without any event. */
const LISTEN_EVERY_MS = 10_000;
const NOTHING_HEARD: IntelligenceResponse = { armies: {}, garrisons: {}, convoys: {} };

/** Anchors the server's clock reading to this browser's monotonic timer (spec 5.3). */
const toLocalClock = (state: ClockState): GameClock => ({
  anchorRealTime: performance.now(),
  anchorGameTime: Date.parse(state.gameTime),
  speedMultiplier: state.speedMultiplier,
  paused: state.paused,
});

/** For what follows real time (spec 5.6): the computer's own clock may be wrong. */
const toRealOffset = (state: ClockState): number =>
  Date.parse(state.serverRealTime) - performance.now();

const toTimeline = ({ points, speedMultiplier }: ClockTimeline): Timeline => ({
  points: points.map((p) => ({
    realTime: Date.parse(p.realTime),
    gameTime: Date.parse(p.gameTime),
  })),
  speedMultiplier,
});

/**
 * Runs an async load so that only the most recent call may apply its result.
 * A slow, outdated response can then never overwrite a newer one.
 */
function useLatest() {
  const latest = useRef(0);
  return useCallback(async <T>(load: () => Promise<T>, apply: (value: T) => void) => {
    const id = ++latest.current;
    const value = await load();
    if (id === latest.current) apply(value);
  }, []);
}

/**
 * Loads game state on every (re)connection and keeps it current from socket
 * events. Commands go to the REST API; the server decides, and its events
 * update this state.
 */
export function useGame(playerId: string, onUnauthenticated: () => void): GameState {
  const [clock, setClock] = useState<GameClock | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [realTimeOffset, setRealTimeOffset] = useState(0);
  const [catchingUp, setCatchingUp] = useState<CatchUpState | null>(null);
  const [balances, setBalances] = useState<AssetBalances>({});
  const [goodsFrom, setGoodsFrom] = useState<GoodsSource>(AUTOMATIC);
  const [bank, setBank] = useState<BankResponse | null>(null);
  const { own, refreshOwn, refreshSome } = useOwnBuildings();
  const [around, setAround] = useState<Surroundings>(NOTHING_AROUND);
  const [claims, setClaims] = useState<ClaimsResponse>(NO_CLAIMS);
  const area = useRef<Omit<AreaRequest, 'fresh'> | null>(null);
  const [research, setResearch] = useState<ResearchResponse | null>(null);
  const [ownArmies, setOwnArmies] = useState<readonly Army[]>([]);
  const [traffic, setTraffic] = useState<ConvoyListResponse | null>(null);
  const ownConvoys = traffic?.convoys ?? NO_CONVOYS;
  const [heard, setHeard] = useState<IntelligenceResponse>(NOTHING_HEARD);
  const [market, setMarket] = useState<MarketResponse['listings']>([]);
  const [marketSteps, setMarketSteps] = useState(0);
  const [marketTaxPercent, setMarketTaxPercent] = useState(0);
  const { battles, refreshBattles, refreshSomeBattles } = useBattles();
  const [trophies, setTrophies] = useState<readonly Trophy[]>([]);
  const [trades, setTrades] = useState<readonly Trade[]>([]);
  const [tradeOrders, setTradeOrders] = useState<readonly TradeOrder[]>([]);
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  /** Cleared since the battles were loaded. */
  const [honored, setHonored] = useState<ReadonlySet<string>>(new Set());
  const nextToastId = useRef(0);
  const latestTimeline = useLatest();
  const latestAssets = useLatest();
  const latestSource = useLatest();
  const latestBank = useLatest();
  const latestResearch = useLatest();
  const latestArmies = useLatest();
  const latestConvoys = useLatest();
  const latestHeard = useLatest();
  const latestMarket = useLatest();
  const latestClaims = useLatest();
  const latestTrophies = useLatest();
  const latestTrades = useLatest();
  const latestOrders = useLatest();

  const worldBuildings = useMemo(() => {
    const mine = new Set(own.buildings.map((b) => b.id));
    return [...own.buildings, ...[...around.buildings.values()].filter((b) => !mine.has(b.id))];
  }, [own.buildings, around.buildings]);
  const armies = useMemo(
    () => [...ownArmies, ...around.armies.values()],
    [ownArmies, around.armies],
  );
  const convoys = useMemo(
    () => [...ownConvoys, ...around.convoys.values()],
    [ownConvoys, around.convoys],
  );
  const settlements = useMemo(() => [...around.settlements.values()], [around.settlements]);

  const dismissToast = useCallback(
    (id: number) => setToasts((all) => all.filter((t) => t.id !== id)),
    [],
  );
  const notify = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = nextToastId.current++;
      setToasts((all) => [...all.slice(-2), { id, message, kind }]);
      setTimeout(() => dismissToast(id), TOAST_MS);
    },
    [dismissToast],
  );

  const { pins, toggle, refresh: refreshPins, apply: applyPins } = usePinnedResources(notify);
  const pinned = useMemo(() => ({ pins, toggle }), [pins, toggle]);
  const isHonored = useCallback((b: Battle) => b.honored || honored.has(b.id), [honored]);

  // A failed background refresh is not worth interrupting the player for: the
  // connection indicator shows trouble, and reconnecting reloads everything.
  const refreshTimeline = useCallback(
    () => latestTimeline(fetchTimeline, (t) => setTimeline(toTimeline(t))).catch(console.warn),
    [latestTimeline],
  );

  const refreshAssets = useCallback(async () => {
    // Newer balances may arrive by event meanwhile, which say nothing about the store.
    const answer = gameApi.fetchAssets();
    await Promise.all([
      latestAssets(
        () => answer,
        (a) => setBalances(a.balances),
      ),
      latestSource(
        () => answer,
        (a) => setGoodsFrom(a.goodsFrom),
      ),
    ]).catch(console.warn);
  }, [latestAssets, latestSource]);

  const refreshBank = useCallback(
    () => latestBank(bankApi.fetchBank, setBank).catch(console.warn),
    [latestBank],
  );
  /** Own banks that are not as they should be: their accounts are frozen, or not there yet. */
  const troubled = own.buildings
    .filter((b) => buildingDefinition(b.buildingType)?.bank)
    .filter((b) => b.status !== 'active' || b.damagedAt || attackersOf(armies, b.id).length > 0)
    .map((b) => b.id)
    .join();
  useEffect(() => {
    void refreshBank();
  }, [troubled, refreshBank]);

  const refreshResearch = useCallback(
    () => latestResearch(gameApi.fetchResearch, setResearch).catch(console.warn),
    [latestResearch],
  );

  const refreshArmies = useCallback(
    () => latestArmies(armyApi.fetchArmies, (r) => setOwnArmies(r.armies)).catch(console.warn),
    [latestArmies],
  );

  const refreshConvoys = useCallback(
    () => latestConvoys(logisticsApi.fetchConvoys, setTraffic).catch(console.warn),
    [latestConvoys],
  );

  const refreshMarket = useCallback(
    () =>
      latestMarket(logisticsApi.fetchMarket, (r) => {
        setMarket(r.listings);
        setMarketTaxPercent(r.taxPercent);
      }).catch(console.warn),
    [latestMarket],
  );

  const refreshClaims = useCallback(
    () => latestClaims(fetchClaims, setClaims).catch(console.warn),
    [latestClaims],
  );

  const refreshTrophies = useCallback(
    () =>
      latestTrophies(gameApi.fetchAssets, (a) => setTrophies(trophiesIn(a.uniqueAssets))).catch(
        console.warn,
      ),
    [latestTrophies],
  );

  const refreshTrades = useCallback(
    () => latestTrades(tradeApi.fetchTrades, (r) => setTrades(r.trades)).catch(console.warn),
    [latestTrades],
  );

  const refreshTradeOrders = useCallback(
    () =>
      latestOrders(tradeApi.fetchTradeOrders, (r) => setTradeOrders(r.orders)).catch(console.warn),
    [latestOrders],
  );

  const listens = own.buildings.some(
    (b) => b.status === 'active' && buildingDefinition(b.buildingType)?.reveals,
  );
  useEffect(() => {
    if (!listens) return;
    const listen = () =>
      void latestHeard(logisticsApi.fetchIntelligence, setHeard).catch(console.warn);
    listen();
    const timer = setInterval(listen, LISTEN_EVERY_MS);
    return () => clearInterval(timer);
    // Whenever something changes on the map, there may be news.
  }, [listens, armies, convoys, latestHeard]);

  /** Reloads one own building, or all if it has an aura: others then work differently (spec 7.6). */
  const refreshBuilding = (
    id: string,
    type = own.buildings.find((b) => b.id === id)?.buildingType,
  ) => void (type && !buildingDefinition(type)?.auras ? refreshSome([id]) : refreshOwn());

  const reload = () => {
    void refreshTimeline();
    void refreshOwn();
    void refreshClaims();
    void refreshResearch();
    void refreshArmies();
    void refreshConvoys();
    void refreshMarket();
    setMarketSteps((n) => n + 1);
    void refreshBattles();
    void refreshTrophies();
    void refreshTrades();
    void refreshTradeOrders();
    void refreshPins();
    void refreshBank();
    void refreshAssets();
    if (area.current) watchArea({ ...area.current, fresh: true });
  };

  const onArea = (update: AreaUpdate) => {
    setAround((known) => applyUpdate(known, update));
    for (const { id, buildingType } of update.own.buildings) {
      refreshBuilding(id, buildingType);
      if (buildingDefinition(buildingType)?.research) void refreshResearch();
    }
    if (update.own.armies) void refreshArmies();
    if (update.own.convoys) {
      void refreshConvoys();
      void refreshTrophies(); // One may have brought some.
    }
    if (update.battles.length > 0) void refreshSomeBattles(update.battles);
  };

  const onEvent = ({ event, payload }: RealtimeEvent) => {
    // A great deal happens then, and everything is reloaded once it is done.
    if (catchingUp && !HEARD_WHILE_CATCHING_UP.includes(event)) return;
    switch (event) {
      case 'session.ready':
        if (!payload.clock) return; // No world yet; the map reports that.
        setClock(toLocalClock(payload.clock));
        setRealTimeOffset(toRealOffset(payload.clock));
        setCatchingUp(payload.catchingUp);
        if (!payload.catchingUp) reload();
        return;
      case 'world.catchup.changed':
        setCatchingUp(payload.state);
        if (!payload.state) reload();
        return;
      case 'world.clock.changed':
        setClock(toLocalClock(payload));
        setRealTimeOffset(toRealOffset(payload));
        void refreshTimeline();
        return;
      case 'player.assets.changed':
        void latestAssets(async () => payload.balances, setBalances);
        return;
      case 'player.store.chosen':
        void latestSource(async () => payload.goodsFrom, setGoodsFrom);
        return;
      case 'player.bank.changed':
        void refreshBank();
        return;
      case 'world.settings.changed':
        void refreshBank(); // The tariff.
        void refreshMarket(); // The market tax.
        return;
      case 'player.building.changed':
        refreshBuilding(payload.buildingId);
        return;
      case 'player.schedules.changed':
        void refreshConvoys();
        return;
      case 'player.stocks.changed':
        void refreshSome(payload.buildingIds);
        return;
      case 'player.research.changed':
        void refreshResearch();
        void refreshOwn(); // Production rates may have changed.
        void refreshConvoys(); // So may their limit.
        return;
      case 'area.changed':
        onArea(payload);
        return;
      case 'world.claims.changed':
        void refreshClaims();
        return;
      case 'world.market.changed':
        setMarket((all) =>
          all.map((l) => (l.assetId === payload.assetId ? { ...l, ...payload } : l)),
        );
        return;
      case 'world.market.moved':
        setMarketSteps((n) => n + 1);
        void refreshMarket();
        return;
      case 'player.trophy.awarded':
        void refreshTrophies();
        return;
      case 'player.trade.changed':
      case 'world.trade.changed':
        void refreshTrades();
        void refreshTrophies(); // One may have been given or received.
        return;
      case 'player.tradeOrders.changed':
        void refreshTradeOrders();
        return;
      case 'player.preferences.changed':
        applyPins(payload.pinnedResources);
        return;
      case 'player.grave.honored':
        setHonored((all) => new Set(all).add(payload.battleId));
        return;
      case 'world.announcement':
      case 'player.notification':
        notify(payload.message);
    }
  };
  const { status: connection, watchArea } = useRealtime({ onUnauthenticated, onEvent });
  const watch = useCallback(
    (wanted: Omit<AreaRequest, 'fresh'>) => {
      const before = area.current;
      area.current = wanted;
      // The first time nothing is known yet, and if that comes too early `reload` asks.
      if (JSON.stringify(wanted) !== JSON.stringify(before)) {
        watchArea({ ...wanted, fresh: before === null });
      }
    },
    [watchArea],
  );

  const commands = useMemo(() => {
    const reportCollection = (result: CollectResponse) => {
      const { collected, delivered, leftBehind, undelivered } = result;
      setBalances(result.balances);
      // A building that waited for these goods may have taken some already.
      void refreshAssets();
      const any = (goods: object) => Object.keys(goods).length > 0;
      const names = (goods: object) =>
        Object.keys(goods)
          .map((id) => assetName(id).toLowerCase())
          .join(', ');
      const lines = [
        any(collected) && `Collected ${formatAmounts(collected)}.`,
        any(delivered) && `Sent ${formatAmounts(delivered)} to your stores.`,
        any(leftBehind) && `Your main inventory is full of ${names(leftBehind)}.`,
        any(undelivered) && `Your stores have no room for all the ${names(undelivered)}.`,
      ];
      notify(lines.filter(Boolean).join(' ') || 'Nothing to collect yet.');
    };
    return {
      build: async (request: ConstructBuildingRequest) => {
        const { balances, building } = await gameApi.constructBuilding(request);
        setBalances(balances);
        await refreshSome([building.id]);
      },
      collect: async (id: string) => {
        reportCollection(await gameApi.collectFromBuilding(id));
        await refreshSome([id]);
      },
      collectAll: async () => reportCollection(await gameApi.collectFromAll()),
      nameBuilding: async (id: string, name: string) => {
        await gameApi.nameBuilding(id, name);
        await refreshSome([id]);
      },
      removeBuilding: async (id: string, how: 'cancel' | 'dismantle') => {
        const result = await gameApi.removeBuilding(id, how);
        setBalances(result.balances);
        // All of them, because the next one may now be free or cheaper.
        await refreshOwn();
        return result;
      },
      repairBuilding: async (id: string) => {
        setBalances((await gameApi.repairBuilding(id)).balances);
        await refreshSome([id]);
      },
      setDefensive: async (id: string, defensive: boolean) => {
        await gameApi.setDefensive(id, defensive);
        await Promise.all([refreshSome([id]), refreshArmies()]);
      },
      startJob: async (buildingId: string, request: StartJobRequest) => {
        setBalances((await gameApi.startJob(buildingId, request)).balances);
        await refreshSome([buildingId]);
      },
      setRecipe: async (buildingId: string, recipeId: string | null) => {
        setBalances((await gameApi.setRecipe(buildingId, recipeId)).balances);
        await refreshSome([buildingId]);
      },
      setCrop: async (buildingId: string, cropId: string) => {
        await logisticsApi.setCrop(buildingId, cropId);
        await refreshSome([buildingId]);
      },
      setLogistics: async (warehouseId: string, settings: SetLogisticsRequest) => {
        await logisticsApi.setLogistics(warehouseId, settings);
        await refreshSome([warehouseId]);
      },
      moveStock: async (warehouseId: string, request: MoveStockRequest) => {
        setBalances((await logisticsApi.moveStock(warehouseId, request)).balances);
        await Promise.all([refreshSome([warehouseId]), refreshTrophies()]);
      },
      setLinks: async (buildingId: string, links: SetLinksRequest) => {
        await logisticsApi.setLinks(buildingId, links);
        await refreshSome([buildingId]);
      },
      sendConvoy: async (request: SendConvoyRequest) => {
        await logisticsApi.sendConvoy(request);
        await Promise.all([refreshConvoys(), refreshOwn(), refreshTrophies(), refreshArmies()]);
      },
      saveSchedule: async (id: string | null, request: ConvoyScheduleRequest) => {
        await logisticsApi.saveSchedule(id, request);
        await refreshConvoys();
      },
      deleteSchedule: async (id: string) => {
        await logisticsApi.deleteSchedule(id);
        await refreshConvoys();
      },
      escortConvoy: async (id: string, convoyId: string) => {
        await armyApi.escortConvoy(id, convoyId);
        await Promise.all([refreshArmies(), refreshConvoys()]);
      },
      placeOrder: async (request: MarketOrderRequest) => {
        const { coins, balances } = await logisticsApi.placeOrder(request);
        setBalances(balances);
        return coins;
      },
      raidConvoy: async (id: string, convoyId: string) => {
        await armyApi.raidConvoy(id, convoyId);
        await refreshArmies();
      },
      setRaiding: async (id: string, raiding: boolean) => {
        await armyApi.setRaiding(id, raiding);
        await refreshArmies();
      },
      transferUnits: async (buildingId: string, request: TransferUnitsRequest) => {
        await gameApi.transferUnits(buildingId, request);
        await refreshSome([buildingId]);
      },
      startResearch: async (researchId: string, buy?: BuyMaterials) => {
        setBalances((await gameApi.startResearch(researchId, buy)).balances);
        await refreshResearch();
      },
      createArmy: async (request: CreateArmyRequest) => {
        const { army } = await armyApi.createArmy(request);
        await Promise.all([refreshArmies(), refreshOwn()]);
        return army.id;
      },
      transferArmyUnits: async (request: TransferArmyUnitsRequest) => {
        await armyApi.transferArmyUnits(request);
        await Promise.all([refreshArmies(), refreshOwn()]);
      },
      nameArmy: async (id: string, name: string) => {
        await armyApi.nameArmy(id, name);
        await refreshArmies();
      },
      moveArmy: async (id: string, destination: MoveArmyRequest) => {
        await armyApi.moveArmy(id, destination);
        await refreshArmies();
      },
      stationArmy: async (id: string, buildingId: string) => {
        await armyApi.stationArmy(id, buildingId);
        await Promise.all([refreshArmies(), refreshOwn()]);
      },
      attackBuilding: async (id: string, buildingId: string) => {
        await armyApi.attackBuilding(id, buildingId);
        await refreshArmies();
      },
      stopArmy: async (id: string) => {
        await armyApi.stopArmy(id);
        await refreshArmies();
      },
      setArmyStance: async (id: string, stance: ArmyStance) => {
        await armyApi.setArmyStance(id, stance);
        await refreshArmies();
      },
      bombardArmy: async (id: string, target: BombardmentTarget) => {
        await armyApi.bombardArmy(id, target);
        await refreshArmies();
      },
      pursueArmy: async (id: string, targetArmyId: string) => {
        await armyApi.pursueArmy(id, targetArmyId);
        await refreshArmies();
      },
      chooseAccount: async (accountId: string) => {
        const answer = await bankApi.choosePayingAccount(accountId);
        await latestBank(async () => answer, setBank);
      },
      chooseGoodsSource: async (source: GoodsSource) => {
        const { goodsFrom: chosen } = await logisticsApi.chooseGoodsSource(source);
        await latestSource(async () => chosen, setGoodsFrom);
      },
      transferMoney: async (request: BankTransferRequest) => {
        const answer = await bankApi.transferMoney(request);
        await latestBank(async () => answer, setBank);
      },
      sendOffer: async (request: CreateTradeRequest) => {
        await tradeApi.createTrade(request);
        await Promise.all([refreshTrades(), refreshOwn(), refreshTrophies()]);
      },
      acceptOffer: async (id: string, request: AcceptTradeRequest) => {
        await tradeApi.acceptTrade(id, request);
        await Promise.all([refreshTrades(), refreshOwn(), refreshArmies()]);
      },
      closeOffer: async (id: string, how: 'cancel' | 'decline') => {
        await tradeApi.closeTrade(id, how);
        await Promise.all([refreshTrades(), refreshOwn(), refreshTrophies()]);
      },
      addTradeOrder: async (request: CreateTradeOrderRequest) => {
        await tradeApi.createTradeOrder(request);
        await Promise.all([refreshTradeOrders(), refreshTrades(), refreshOwn()]);
      },
      removeTradeOrder: async (id: string) => {
        await tradeApi.removeTradeOrder(id);
        await Promise.all([refreshTradeOrders(), refreshTrades(), refreshOwn()]);
      },
      honorGrave: async (id: string) => {
        await battleApi.honorGrave(id);
        setHonored((all) => new Set(all).add(id));
      },
      joinBattle: async (id: string, request: JoinBattleRequest) => {
        await battleApi.joinBattle(id, request);
        await refreshArmies();
      },
    };
  }, [
    notify,
    refreshOwn,
    refreshSome,
    refreshResearch,
    refreshArmies,
    refreshConvoys,
    refreshTrades,
    refreshTradeOrders,
    refreshTrophies,
    refreshAssets,
    latestSource,
    latestBank,
  ]);

  const coins = spendable(bank);
  const holdings = useMemo(() => everythingIn(balances, own.buildings), [balances, own.buildings]);
  const stores = useMemo(
    () => storesOf(balances, own.buildings, ownConvoys),
    [balances, own.buildings, ownConvoys],
  );
  const purse = useMemo(() => {
    const store = payingStore(stores, goodsFrom);
    return { ...(store?.goods ?? holdings), [COINS]: coins };
  }, [stores, goodsFrom, holdings, coins]);

  return {
    connection,
    catchingUp,
    clock,
    realTimeOffset,
    timeline,
    balances,
    stores,
    bank,
    coins,
    holdings,
    goodsFrom,
    purse,
    worldBuildings,
    settlements,
    claims,
    land: around.land,
    watch,
    ownBuildings: own.buildings,
    freeConstructions: own.freeConstructions,
    research,
    armies,
    convoys,
    schedules: traffic?.schedules ?? [],
    convoyLimit: traffic?.limit ?? null,
    intelligence: listens ? heard : NOTHING_HEARD,
    market,
    marketSteps,
    marketTaxPercent,
    battles,
    trophies,
    trades,
    tradeOrders,
    pinned,
    isHonored,
    toasts,
    notify,
    dismissToast,
    ...commands,
  };
}
