import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameClock, Timeline } from '@vanguard/game-engine';
import type {
  AcceptTradeRequest,
  Army,
  ArmyStance,
  BombardmentTarget,
  AssetBalances,
  Battle,
  BuildingListResponse,
  ClockState,
  ClockTimeline,
  CollectResponse,
  ConstructBuildingRequest,
  Convoy,
  CreateArmyRequest,
  CreateTradeRequest,
  IntelligenceResponse,
  JoinBattleRequest,
  MarketListing,
  MarketOrderRequest,
  MoveArmyRequest,
  MoveStockRequest,
  OwnedBuilding,
  PublicBuilding,
  RealtimeEvent,
  ResearchResponse,
  SendConvoyRequest,
  SetLogisticsRequest,
  StartJobRequest,
  Trade,
  TransferArmyUnitsRequest,
  TransferUnitsRequest,
} from '@vanguard/shared';
import * as armyApi from '../api/armies';
import * as battleApi from '../api/battles';
import * as gameApi from '../api/game';
import * as logisticsApi from '../api/logistics';
import * as tradeApi from '../api/trades';
import { fetchTimeline, fetchWorldBuildings } from '../api/world';
import { buildingDefinition } from '../game/definitions';
import { formatAmounts } from '../game/format';
import { everythingIn } from '../game/stores';
import { trophiesIn, type Trophy } from '../game/trophies';
import { useRealtime, type ConnectionStatus } from '../sockets/useRealtime';
import { usePinnedResources, type PinnedResources } from './usePinnedResources';

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}
export type ToastKind = 'info' | 'error';

/** Live game state for the logged-in player, plus the commands they can give. */
export interface GameState {
  connection: ConnectionStatus;
  /** Null until the first synchronisation with the server. */
  clock: GameClock | null;
  /** The server's real time (ms) is this much ahead of `performance.now()`. */
  realTimeOffset: number;
  /** Tells when things happened in the real world. Null until loaded. */
  timeline: Timeline | null;
  /** The main inventory. */
  balances: AssetBalances;
  /** The main inventory and all warehouses: what construction, repairs and research are paid from. */
  purse: AssetBalances;
  /** Every building in the world, as any player sees it. */
  worldBuildings: readonly PublicBuilding[];
  ownBuildings: readonly OwnedBuilding[];
  freeConstructions: readonly string[];
  /** Null until loaded. */
  research: ResearchResponse | null;
  /** Every army in the world; `units` is set for the player's own only. */
  armies: readonly Army[];
  /** Every convoy on its way; what it carries is known for the player's own only. */
  convoys: readonly Convoy[];
  /** What the player's radio towers know about others. */
  intelligence: IntelligenceResponse;
  /** What the market trades in. */
  market: readonly MarketListing[];
  /** Battles in progress, then finished ones of anyone, newest first. */
  battles: readonly Battle[];
  /** The player's own, the latest first. */
  trophies: readonly Trophy[];
  /** Open offers to and from the player and all open listings, then the last closed ones. */
  trades: readonly Trade[];
  sendOffer: (request: CreateTradeRequest) => Promise<void>;
  acceptOffer: (tradeId: string, request: AcceptTradeRequest) => Promise<void>;
  closeOffer: (tradeId: string, how: 'cancel' | 'decline') => Promise<void>;
  pinned: PinnedResources;
  /** Whether the player has cleared the grave of a battle from their map. */
  isHonored: (battle: Battle) => boolean;
  honorGrave: (battleId: string) => Promise<void>;
  toasts: readonly Toast[];
  notify: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  build: (request: ConstructBuildingRequest) => Promise<void>;
  collect: (buildingId: string) => Promise<void>;
  collectAll: (capitalId?: string) => Promise<void>;
  nameBuilding: (buildingId: string, name: string) => Promise<void>;
  repairBuilding: (buildingId: string) => Promise<void>;
  /** Whether the units inside attack enemies who come close. */
  setDefensive: (buildingId: string, defensive: boolean) => Promise<void>;
  startJob: (buildingId: string, request: StartJobRequest) => Promise<void>;
  /** What a continuous building makes from now on; null to stop it. */
  setRecipe: (buildingId: string, recipeId: string | null) => Promise<void>;
  /** What a farm grows from now on. */
  setCrop: (buildingId: string, cropId: string) => Promise<void>;
  setLogistics: (warehouseId: string, settings: SetLogisticsRequest) => Promise<void>;
  moveStock: (warehouseId: string, request: MoveStockRequest) => Promise<void>;
  sendConvoy: (request: SendConvoyRequest) => Promise<void>;
  /** Returns the coins that were paid, by either side. */
  placeOrder: (request: MarketOrderRequest) => Promise<number>;
  raidConvoy: (armyId: string, convoyId: string) => Promise<void>;
  setRaiding: (armyId: string, raiding: boolean) => Promise<void>;
  transferUnits: (buildingId: string, request: TransferUnitsRequest) => Promise<void>;
  startResearch: (researchId: string) => Promise<void>;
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

const TOAST_MS = 5_000;
/** Armies and convoys come and go within reach of a radio tower without any event. */
const LISTEN_EVERY_MS = 10_000;
const NOTHING_HEARD: IntelligenceResponse = { armies: {}, garrisons: {}, convoys: {} };

const withPrivateOf = (army: Army, known: Army | undefined): Army =>
  known?.units
    ? {
        ...army,
        units: known.units,
        stance: known.stance,
        wounds: known.wounds,
        supplies: known.supplies,
        bombarding: known.bombarding,
        dugInAt: known.dugInAt,
        pursuingArmyId: known.pursuingArmyId,
        joiningBattleId: known.joiningBattleId,
        safeConductFrom: known.safeConductFrom,
        raidingConvoyId: known.raidingConvoyId,
        raiding: known.raiding,
        target: known.target,
      }
    : army;
const NO_BUILDINGS: BuildingListResponse = { buildings: [], freeConstructions: [] };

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
  const [balances, setBalances] = useState<AssetBalances>({});
  const [own, setOwn] = useState<BuildingListResponse>(NO_BUILDINGS);
  const [research, setResearch] = useState<ResearchResponse | null>(null);
  const [worldBuildings, setWorldBuildings] = useState<readonly PublicBuilding[]>([]);
  const [armies, setArmies] = useState<readonly Army[]>([]);
  const [convoys, setConvoys] = useState<readonly Convoy[]>([]);
  const [heard, setHeard] = useState<IntelligenceResponse>(NOTHING_HEARD);
  const [market, setMarket] = useState<readonly MarketListing[]>([]);
  const [battles, setBattles] = useState<readonly Battle[]>([]);
  const [trophies, setTrophies] = useState<readonly Trophy[]>([]);
  const [trades, setTrades] = useState<readonly Trade[]>([]);
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  /** Cleared since the battles were loaded. */
  const [honored, setHonored] = useState<ReadonlySet<string>>(new Set());
  const nextToastId = useRef(0);
  const latestTimeline = useLatest();
  const latestOwn = useLatest();
  const latestWorld = useLatest();
  const latestAssets = useLatest();
  const latestResearch = useLatest();
  const latestArmies = useLatest();
  const latestConvoys = useLatest();
  const latestHeard = useLatest();
  const latestMarket = useLatest();
  const latestBattles = useLatest();
  const latestTrophies = useLatest();
  const latestTrades = useLatest();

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
  const refreshOwn = useCallback(
    () => latestOwn(gameApi.fetchOwnBuildings, setOwn).catch(console.warn),
    [latestOwn],
  );
  const refreshWorld = useCallback(
    () =>
      latestWorld(fetchWorldBuildings, (r) => setWorldBuildings(r.buildings)).catch(console.warn),
    [latestWorld],
  );

  const refreshTimeline = useCallback(
    () => latestTimeline(fetchTimeline, (t) => setTimeline(toTimeline(t))).catch(console.warn),
    [latestTimeline],
  );

  const refreshResearch = useCallback(
    () => latestResearch(gameApi.fetchResearch, setResearch).catch(console.warn),
    [latestResearch],
  );

  const refreshArmies = useCallback(
    () => latestArmies(armyApi.fetchArmies, (r) => setArmies(r.armies)).catch(console.warn),
    [latestArmies],
  );

  const refreshConvoys = useCallback(
    () =>
      latestConvoys(logisticsApi.fetchConvoys, (r) => setConvoys(r.convoys)).catch(console.warn),
    [latestConvoys],
  );

  const refreshMarket = useCallback(
    () => latestMarket(logisticsApi.fetchMarket, (r) => setMarket(r.listings)).catch(console.warn),
    [latestMarket],
  );

  const refreshBattles = useCallback(
    () => latestBattles(battleApi.fetchBattles, (r) => setBattles(r.battles)).catch(console.warn),
    [latestBattles],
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
  }, [listens, armies, convoys, worldBuildings, latestHeard]);

  const onEvent = ({ event, payload }: RealtimeEvent) => {
    switch (event) {
      case 'session.ready':
        if (!payload.clock) return; // No world yet; the map reports that.
        setClock(toLocalClock(payload.clock));
        setRealTimeOffset(toRealOffset(payload.clock));
        void refreshTimeline();
        void refreshOwn();
        void refreshWorld();
        void refreshResearch();
        void refreshArmies();
        void refreshConvoys();
        void refreshMarket();
        void refreshBattles();
        void refreshTrophies();
        void refreshTrades();
        void refreshPins();
        latestAssets(gameApi.fetchAssets, (a) => setBalances(a.balances)).catch(console.warn);
        return;
      case 'world.clock.changed':
        setClock(toLocalClock(payload));
        setRealTimeOffset(toRealOffset(payload));
        void refreshTimeline();
        return;
      case 'player.assets.changed':
        void latestAssets(async () => payload.balances, setBalances);
        void refreshOwn();
        return;
      case 'player.building.changed':
        void refreshOwn();
        return;
      case 'player.research.changed':
        void refreshResearch();
        void refreshOwn(); // Production rates may have changed.
        return;
      case 'world.building.created':
      case 'world.building.completed':
      case 'world.building.changed':
        setWorldBuildings((all) => [...all.filter((b) => b.id !== payload.id), payload]);
        // Also discards any world refresh still in flight, which may predate this event.
        void refreshWorld();
        if (payload.ownerId === playerId) {
          void refreshOwn();
          void refreshResearch(); // It may be a university.
        }
        return;
      case 'world.building.removed':
        setWorldBuildings((all) => all.filter((b) => b.id !== payload.buildingId));
        void refreshWorld();
        void refreshOwn();
        void refreshResearch(); // It may have been a university.
        return;
      case 'world.army.changed':
        // The public view leaves out what only the owner is told. Keep what is
        // known of an own army until the reload brings the rest.
        setArmies((all) => [
          ...all.filter((a) => a.id !== payload.id),
          withPrivateOf(
            payload,
            all.find((a) => a.id === payload.id),
          ),
        ]);
        void refreshArmies();
        return;
      case 'world.army.removed':
        setArmies((all) => all.filter((a) => a.id !== payload.armyId));
        void refreshArmies();
        return;
      case 'world.convoy.changed':
        void refreshConvoys();
        return;
      case 'world.convoy.removed':
        setConvoys((all) => all.filter((c) => c.id !== payload.convoyId));
        void refreshConvoys();
        void refreshTrophies(); // It may have brought one.
        return;
      case 'world.market.changed':
        setMarket((all) => all.map((l) => (l.assetId === payload.assetId ? payload : l)));
        return;
      case 'world.battle.changed':
        void refreshBattles();
        return;
      case 'player.trophy.awarded':
        void refreshTrophies();
        return;
      case 'player.trade.changed':
      case 'world.trade.changed':
        void refreshTrades();
        void refreshTrophies(); // One may have been given or received.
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
  const connection = useRealtime({ onUnauthenticated, onEvent });

  const commands = useMemo(() => {
    const reportCollection = ({ collected, balances }: CollectResponse) => {
      setBalances(balances);
      // A building that waited for these goods may have taken some already.
      latestAssets(gameApi.fetchAssets, (a) => setBalances(a.balances)).catch(console.warn);
      notify(
        Object.keys(collected).length > 0
          ? `Collected ${formatAmounts(collected)}.`
          : 'Nothing to collect yet.',
      );
      void refreshOwn();
    };
    return {
      build: async (request: ConstructBuildingRequest) => {
        const { balances } = await gameApi.constructBuilding(request);
        setBalances(balances);
        await refreshOwn();
      },
      collect: async (id: string) => reportCollection(await gameApi.collectFromBuilding(id)),
      collectAll: async (capitalId?: string) =>
        reportCollection(await gameApi.collectFromAll(capitalId)),
      nameBuilding: async (id: string, name: string) => {
        await gameApi.nameBuilding(id, name);
        await Promise.all([refreshWorld(), refreshOwn()]);
      },
      repairBuilding: async (id: string) => {
        setBalances((await gameApi.repairBuilding(id)).balances);
        await Promise.all([refreshWorld(), refreshOwn(), refreshResearch()]);
      },
      setDefensive: async (id: string, defensive: boolean) => {
        await gameApi.setDefensive(id, defensive);
        await Promise.all([refreshOwn(), refreshArmies()]);
      },
      startJob: async (buildingId: string, request: StartJobRequest) => {
        setBalances((await gameApi.startJob(buildingId, request)).balances);
        await refreshOwn();
      },
      setRecipe: async (buildingId: string, recipeId: string | null) => {
        setBalances((await gameApi.setRecipe(buildingId, recipeId)).balances);
        await refreshOwn();
      },
      setCrop: async (buildingId: string, cropId: string) => {
        await logisticsApi.setCrop(buildingId, cropId);
        await refreshOwn();
      },
      setLogistics: async (warehouseId: string, settings: SetLogisticsRequest) => {
        await logisticsApi.setLogistics(warehouseId, settings);
        await refreshOwn();
      },
      moveStock: async (warehouseId: string, request: MoveStockRequest) => {
        setBalances((await logisticsApi.moveStock(warehouseId, request)).balances);
        await Promise.all([refreshOwn(), refreshTrophies()]);
      },
      sendConvoy: async (request: SendConvoyRequest) => {
        await logisticsApi.sendConvoy(request);
        await Promise.all([refreshConvoys(), refreshOwn(), refreshTrophies()]);
      },
      placeOrder: async (request: MarketOrderRequest) => {
        const { coins, balances } = await logisticsApi.placeOrder(request);
        setBalances(balances);
        await refreshOwn();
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
        await refreshOwn();
      },
      startResearch: async (researchId: string) => {
        setBalances((await gameApi.startResearch(researchId)).balances);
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
    refreshWorld,
    refreshResearch,
    refreshArmies,
    refreshConvoys,
    refreshTrades,
    refreshTrophies,
    latestAssets,
  ]);

  const purse = useMemo(() => everythingIn(balances, own.buildings), [balances, own.buildings]);

  return {
    connection,
    clock,
    realTimeOffset,
    timeline,
    balances,
    purse,
    worldBuildings,
    ownBuildings: own.buildings,
    freeConstructions: own.freeConstructions,
    research,
    armies,
    convoys,
    intelligence: listens ? heard : NOTHING_HEARD,
    market,
    battles,
    trophies,
    trades,
    pinned,
    isHonored,
    toasts,
    notify,
    dismissToast,
    ...commands,
  };
}
