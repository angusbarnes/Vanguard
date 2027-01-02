import { createContext, use, useCallback, useMemo, useState } from 'react';
import type { StoreLink } from '@vanguard/game-engine';
import type { BattleSide, UnitHolder } from '@vanguard/shared';
import type { GameBridge, MapTarget, TileCoordinate } from '../game/bridge';
import { hasRoomForBoth, useIsCompact } from './useLayout';

/** What is open, selected and being ordered. Nothing here is known to the server. */

export type Section = 'build' | 'buildings' | 'stores' | 'army' | 'research' | 'trade';

/** The tabs of each section; the first one opens by default. */
export const TABS = {
  build: ['all'],
  buildings: ['all'],
  stores: ['goods', 'ship', 'convoys', 'trophies', 'history'],
  army: ['armies', 'units', 'battles'],
  research: ['tree'],
  trade: ['market', 'bank', 'offers', 'new', 'past'],
} as const satisfies Record<Section, readonly string[]>;
export type TabOf<S extends Section> = (typeof TABS)[S][number];

/** Too wide to stay open beside what is selected, on most screens. */
const WIDE: ReadonlySet<Section> = new Set(['stores', 'research', 'trade']);

export type Selection =
  | { tile: TileCoordinate }
  | { armyId: string }
  | { convoyId: string }
  | { battleId: string }
  | null;

/** What the player is choosing on the map. Panels make way for it. */
export type Mode =
  | { kind: 'order'; armyId: string; target: MapTarget | null }
  | { kind: 'place'; buildingType: string; tile: TileCoordinate | null }
  | { kind: 'link'; buildingId: string; link: StoreLink }
  | null;

/** What to send an army to do; the dialog asks which one. */
export type Mission =
  | { type: 'attack'; buildingId: string }
  | { type: 'pursue'; armyId: string }
  | { type: 'raid' | 'escort'; convoyId: string }
  | { type: 'join'; battleId: string; side: BattleSide };

export type Dialog =
  | { kind: 'troops'; from: UnitHolder; to?: string }
  | { kind: 'mission'; mission: Mission }
  /** A convoy schedule to change, or a new one that starts with some of it filled in. */
  | { kind: 'schedule'; id: string | null; start?: ScheduleStart }
  | { kind: 'economy' }
  | { kind: 'remove'; buildingId: string }
  | { kind: 'tradeOrders'; buildingId: string }
  | null;

/** Goods and trophies that are about to go from one store to another. An empty id is the main inventory. */
export interface Shipment {
  from: string;
  /** Null until it is chosen. */
  to: string | null;
  goods: Readonly<Record<string, number>>;
  trophyIds: readonly string[];
}
export type ScheduleStart = Partial<Shipment> & { minutes?: number };
const NO_SHIPMENT: Shipment = { from: '', to: null, goods: {}, trophyIds: [] };

export interface Ui {
  compact: boolean;
  section: Section | null;
  tab: string;
  open: <S extends Section>(section: S, tab?: TabOf<S>) => void;
  /** Opens a section, or closes it if it is the one that is open. */
  toggle: (section: Section) => void;
  closeSection: () => void;

  selection: Selection;
  /** The player selected something on the map itself. `stay` keeps a window open that would make way. */
  onMapSelected: (selection: Selection, stay?: boolean) => void;
  /** These also select it on the map, and show where it is. */
  showTile: (tile: TileCoordinate) => void;
  showArmy: (id: string) => void;
  showConvoy: (id: string) => void;
  showBattle: (id: string, location?: { x: number; y: number }) => void;
  deselect: () => void;

  mode: Mode;
  setMode: (mode: Mode) => void;
  startOrder: (armyId: string) => void;
  /** Without a tile the player chooses one on the map. */
  startPlacing: (buildingType: string, tile?: TileCoordinate) => void;

  /** The player chooses the store of a building on the map. */
  startLinking: (buildingId: string, link: StoreLink) => void;

  dialog: Dialog;
  setDialog: (dialog: Dialog) => void;

  /** The goods whose details are shown among the stores. */
  item: string | null;
  setItem: (id: string | null) => void;
  /** Opens the stores with these goods selected, in one store or in all of them. */
  showItem: (id: string, store?: string | null) => void;
  /** The store whose goods are listed: empty for the main inventory, null for all stores together. */
  store: string | null;
  setStore: (id: string | null) => void;

  shipment: Shipment;
  setShipment: (change: Partial<Shipment>) => void;
  /** Starts a new shipment, and shows it. */
  ship: (shipment: Partial<Shipment>) => void;
}

const UiContext = createContext<Ui | null>(null);
export const UiProvider = UiContext;

export function useUi(): Ui {
  const ui = use(UiContext);
  if (!ui) throw new Error('useUi needs a UiProvider');
  return ui;
}

export function useUiState(bridge: GameBridge): Ui {
  const compact = useIsCompact();
  const [view, setView] = useState<{ section: Section; tab: string } | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [item, setItem] = useState<string | null>(null);
  const [store, setStore] = useState<string | null>(null);
  const [shipment, putShipment] = useState<Shipment>(NO_SHIPMENT);

  const closeSection = useCallback(() => setView(null), []);
  const open = useCallback((section: Section, tab?: string) => {
    setMode(null);
    setView({ section, tab: tab ?? TABS[section][0] });
  }, []);

  /** A window makes way when there is no room for it beside what it leads to. */
  const makeWay = useCallback(
    () => setView((v) => (v && (compact || (WIDE.has(v.section) && !hasRoomForBoth())) ? null : v)),
    [compact],
  );
  const select = useCallback(
    (next: Selection, stay = false) => {
      setSelection(next);
      setMode(null);
      setDialog(null);
      if (!stay) makeWay();
    },
    [makeWay],
  );
  const setShipment = useCallback(
    (change: Partial<Shipment>) => putShipment((s) => ({ ...s, ...change })),
    [],
  );

  return useMemo<Ui>(
    () => ({
      compact,
      section: view?.section ?? null,
      tab: view?.tab ?? '',
      open,
      toggle: (section) => (view?.section === section ? setView(null) : open(section)),
      closeSection,
      selection,
      onMapSelected: select,
      showTile: (tile) => {
        select({ tile });
        bridge.emit('view.select', tile);
      },
      showArmy: (armyId) => {
        select({ armyId });
        bridge.emit('view.selectArmy', armyId);
      },
      showConvoy: (convoyId) => {
        select({ convoyId });
        bridge.emit('view.selectConvoy', convoyId);
      },
      showBattle: (battleId, location) => {
        select({ battleId });
        if (location) bridge.emit('view.selectBattle', { id: battleId, location });
      },
      deselect: () => {
        setSelection(null);
        bridge.emit('view.select', null);
      },
      mode,
      setMode,
      startOrder: (armyId) => {
        setSelection({ armyId });
        setDialog(null);
        setMode({ kind: 'order', armyId, target: null });
      },
      startPlacing: (buildingType, tile) => {
        setDialog(null);
        setMode({ kind: 'place', buildingType, tile: tile ?? null });
      },
      startLinking: (buildingId, link) => {
        setDialog(null);
        setMode({ kind: 'link', buildingId, link });
      },
      dialog,
      setDialog,
      item,
      setItem,
      store,
      setStore,
      showItem: (id, from = null) => {
        setItem(id);
        setStore(from);
        open('stores', 'goods');
      },
      shipment,
      setShipment,
      ship: (next) => {
        putShipment({ ...NO_SHIPMENT, ...next });
        open('stores', 'ship');
      },
    }),
    [
      bridge,
      closeSection,
      compact,
      dialog,
      item,
      mode,
      open,
      select,
      selection,
      setShipment,
      shipment,
      store,
      view,
    ],
  );
}
