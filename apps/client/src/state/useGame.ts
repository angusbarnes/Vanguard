import { useCallback, useMemo, useRef, useState } from 'react';
import type { GameClock } from '@vanguard/game-engine';
import type {
  AssetBalances,
  BuildingListResponse,
  ClockState,
  CollectResponse,
  ConstructBuildingRequest,
  OwnedBuilding,
  PublicBuilding,
  RealtimeEvent,
} from '@vanguard/shared';
import * as gameApi from '../api/game';
import { fetchWorldBuildings } from '../api/world';
import { formatAmounts } from '../game/format';
import { useRealtime, type ConnectionStatus } from '../sockets/useRealtime';

export interface Toast {
  id: number;
  message: string;
}

/** Live game state for the logged-in player, plus the commands they can give. */
export interface GameState {
  connection: ConnectionStatus;
  /** Null until the first synchronisation with the server. */
  clock: GameClock | null;
  balances: AssetBalances;
  /** Every building in the world, as any player sees it. */
  worldBuildings: readonly PublicBuilding[];
  ownBuildings: readonly OwnedBuilding[];
  freeConstructions: readonly string[];
  toasts: readonly Toast[];
  build: (request: ConstructBuildingRequest) => Promise<void>;
  collect: (buildingId: string) => Promise<void>;
  collectAll: (capitalId?: string) => Promise<void>;
}

const TOAST_MS = 5_000;
const NO_BUILDINGS: BuildingListResponse = { buildings: [], freeConstructions: [] };

/** Anchors the server's clock reading to this browser's monotonic timer (spec 5.3). */
const toLocalClock = (state: ClockState): GameClock => ({
  anchorRealTime: performance.now(),
  anchorGameTime: Date.parse(state.gameTime),
  speedMultiplier: state.speedMultiplier,
  paused: state.paused,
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
  const [balances, setBalances] = useState<AssetBalances>({});
  const [own, setOwn] = useState<BuildingListResponse>(NO_BUILDINGS);
  const [worldBuildings, setWorldBuildings] = useState<readonly PublicBuilding[]>([]);
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const nextToastId = useRef(0);
  const latestOwn = useLatest();
  const latestWorld = useLatest();
  const latestAssets = useLatest();

  const notify = useCallback((message: string) => {
    const id = nextToastId.current++;
    setToasts((all) => [...all.slice(-3), { id, message }]);
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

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

  const onEvent = ({ event, payload }: RealtimeEvent) => {
    switch (event) {
      case 'session.ready':
        if (!payload.clock) return; // No world yet; the map reports that.
        setClock(toLocalClock(payload.clock));
        void refreshOwn();
        void refreshWorld();
        latestAssets(gameApi.fetchAssets, (a) => setBalances(a.balances)).catch(console.warn);
        return;
      case 'world.clock.changed':
        setClock(toLocalClock(payload));
        return;
      case 'player.assets.changed':
        void latestAssets(async () => payload.balances, setBalances);
        void refreshOwn();
        return;
      case 'world.building.created':
      case 'world.building.completed':
        setWorldBuildings((all) => [...all.filter((b) => b.id !== payload.id), payload]);
        // Also discards any world refresh still in flight, which may predate this event.
        void refreshWorld();
        if (payload.ownerId === playerId) void refreshOwn();
        return;
      case 'player.notification':
        notify(payload.message);
    }
  };
  const connection = useRealtime({ onUnauthenticated, onEvent });

  const commands = useMemo(() => {
    const reportCollection = ({ collected, balances }: CollectResponse) => {
      setBalances(balances);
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
    };
  }, [notify, refreshOwn]);

  return {
    connection,
    clock,
    balances,
    worldBuildings,
    ownBuildings: own.buildings,
    freeConstructions: own.freeConstructions,
    toasts,
    ...commands,
  };
}
