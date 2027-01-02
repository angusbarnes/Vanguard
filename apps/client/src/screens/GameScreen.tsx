import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { CatchUpState, CurrentPlayer } from '@vanguard/shared';
import { SelectionCard } from '../cards/SelectionCard';
import { EconomyDialog } from '../dialogs/EconomyDialog';
import { MissionDialog } from '../dialogs/MissionDialog';
import { RemoveDialog } from '../dialogs/RemoveDialog';
import { TradeOrdersDialog } from '../dialogs/TradeOrdersDialog';
import { ScheduleDialog } from '../dialogs/ScheduleDialog';
import { TroopsDialog } from '../dialogs/TroopsDialog';
import { GameBridge } from '../game/bridge';
import { capitalsOf, storeAt } from '../game/stores';
import { FirstStep } from '../hud/FirstStep';
import { Hud } from '../hud/Hud';
import { HoverReadout, MapControls } from '../hud/MapControls';
import { ModeBanner } from '../hud/ModeBanner';
import { Nav, SECTIONS } from '../hud/Nav';
import { Overview } from '../hud/Overview';
import { useAuth } from '../state/auth';
import { PlayProvider, type Play } from '../state/play';
import { UiProvider, useUiState, type Selection, type Ui } from '../state/ui';
import { useArea } from '../state/useArea';
import { useGame, type GameState } from '../state/useGame';
import { useInsets } from '../state/useInsets';
import { useMapView } from '../state/useMapView';
import { useWorld } from '../state/useWorld';
import { DragProvider } from '../ui/dnd';
import { Icon } from '../ui/Icon';
import { SectionWindow } from '../windows/SectionWindow';

// Phaser is large (~1 MB); load it only once the player is logged in.
const PhaserGame = lazy(() =>
  import('../components/PhaserGame').then((m) => ({ default: m.PhaserGame })),
);

/** Closer than this, tiles are large enough to choose one. */
const PLACING_ZOOM = 0.5;

export function GameScreen() {
  const { player } = useAuth();
  // Keyed so that switching accounts never shows the previous player's state.
  return player && <GameLoader key={player.id} player={player} />;
}

function GameLoader({ player }: { player: CurrentPlayer }) {
  const { retry } = useAuth();
  const world = useWorld();
  const game = useGame(player.id, retry);
  const { clock } = game;
  if (world.status === 'error') {
    return (
      <div className="splash">
        <p>{world.message}</p>
        <button type="button" className="btn" onClick={world.reload}>
          Try again
        </button>
      </div>
    );
  }
  if (world.status === 'loading' || !clock) return <div className="splash">Loading the world…</div>;
  const play: Play = { game, clock, world: world.world, playerId: player.id };
  return (
    <PlayProvider value={play}>
      <GameShell play={play} player={player} />
      {game.catchingUp && <CatchingUp state={game.catchingUp} />}
    </PlayProvider>
  );
}

/** After a downtime (spec 19.4): nothing can be ordered until the world has caught up. */
function CatchingUp({ state }: { state: CatchUpState }) {
  const from = Date.parse(state.from);
  const done = (Date.parse(state.reached) - from) / Math.max(1, Date.parse(state.until) - from);
  return (
    <div className="splash catching-up" role="status">
      <p>The world is catching up on what happened while the server was away.</p>
      <progress aria-label="Progress" max={1} value={done} />
      <p>{Math.floor(done * 100)}% done</p>
    </div>
  );
}

/**
 * The game (spec 17.18). The map fills the screen; everything else floats over
 * it: a bar at the top, the sections, one window, and a card for what is
 * selected. While the player chooses something on the map, only a banner stays.
 */
function GameShell({ play, player }: { play: Play; player: CurrentPlayer }) {
  const { game, world, playerId } = play;
  const bridge = useMemo(() => new GameBridge(), []);
  const ui = useUiState(bridge);
  const { section, selection, mode, dialog, compact } = ui;
  const root = useRef<HTMLDivElement>(null);
  useMapView(bridge, game, playerId);
  useArea(world, game.watch, ui);
  useInsets(root, bridge, JSON.stringify([section, selection, !!mode, compact]));
  useMapEvents(bridge, (next) => ui.onMapSelected(next, storesFollow(ui, game, next)));
  const linking = mode?.kind === 'link' ? mode.buildingId : null;
  useStartingView(bridge, game, mode?.kind === 'place', linking);
  useShortcuts(ui, game);

  return (
    <UiProvider value={ui}>
      <DragProvider>
        <div className={mode ? 'game choosing' : 'game'} ref={root}>
          <Suspense fallback={<div className="map splash">Loading the map…</div>}>
            <PhaserGame world={world} bridge={bridge} />
          </Suspense>
          <Hud player={player} />
          <Nav />
          <MapControls bridge={bridge} />
          <HoverReadout bridge={bridge} />
          {!mode && (
            <>
              {!selection && !compact && <Overview />}
              {selection && <SelectionCard selection={selection} />}
              {section && <SectionWindow section={section} />}
              {!selection && !section && <FirstStep />}
            </>
          )}
          <ModeBanner bridge={bridge} />
          {dialog?.kind === 'troops' && <TroopsDialog key={dialog.from.id} dialog={dialog} />}
          {dialog?.kind === 'mission' && <MissionDialog mission={dialog.mission} />}
          {dialog?.kind === 'schedule' && <ScheduleDialog id={dialog.id} start={dialog.start} />}
          {dialog?.kind === 'economy' && !compact && <EconomyDialog />}
          {dialog?.kind === 'remove' && <RemoveDialog buildingId={dialog.buildingId} />}
          {dialog?.kind === 'tradeOrders' && <TradeOrdersDialog buildingId={dialog.buildingId} />}
          <Toasts game={game} />
        </div>
      </DragProvider>
    </UiProvider>
  );
}

/**
 * The stores follow the map, also while their window is closed. The goods are
 * those of the store that is pressed, and of the main inventory after anything
 * else. While goods are being shipped, the store becomes the place they go to.
 * Says whether the open window is about what was pressed, and so stays open.
 */
function storesFollow(ui: Ui, game: GameState, selection: Selection): boolean {
  if (!selection || !('tile' in selection)) return false;
  const { x, y } = selection.tile;
  const building = game.ownBuildings.find((b) => b.x === x && b.y === y);
  const store = building && storeAt(game.stores, building);
  ui.setStore(store?.id ?? '');
  if (ui.section !== 'stores') return false;
  if (ui.tab === 'goods') return true;
  if (ui.tab !== 'ship') return false;
  if (!store || store.lootOnly || store.id === ui.shipment.from) return false;
  ui.setShipment({ to: store.id });
  return true;
}

function useMapEvents(bridge: GameBridge, select: Ui['onMapSelected']) {
  const onSelected = useEffectEvent(select);
  useEffect(() => {
    const offs = [
      bridge.on('tile.selected', (tile) => onSelected(tile && { tile })),
      bridge.on('army.selected', (armyId) => onSelected({ armyId })),
      bridge.on('convoy.selected', (convoyId) => onSelected({ convoyId })),
      bridge.on('battle.selected', (battleId) => onSelected({ battleId })),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);
}

/** Starts at the player's capital, and comes back to it when a tile has to be chosen from afar. */
function useStartingView(
  bridge: GameBridge,
  game: GameState,
  placing: boolean,
  /** The building that a store is chosen for: the stores are around it. */
  linkingId: string | null,
) {
  const [zoom, setZoom] = useState<number | null>(null);
  const started = useRef(false);
  useEffect(() => bridge.on('camera.zoomed', setZoom), [bridge]);
  const capital = capitalsOf(game.ownBuildings)[0];
  const ready = zoom !== null && capital !== undefined;
  const focus = useEffectEvent((minZoom: number) => {
    if (capital) bridge.emit('view.focus', { tile: { x: capital.x, y: capital.y }, minZoom });
  });
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    focus(1);
  }, [ready]);
  const comeCloser = useEffectEvent(() => {
    if (zoom !== null && zoom < PLACING_ZOOM) focus(PLACING_ZOOM);
  });
  useEffect(() => {
    if (placing) comeCloser();
  }, [placing]);
  const showAround = useEffectEvent((id: string) => {
    const building = game.ownBuildings.find((b) => b.id === id);
    if (!building) return;
    bridge.emit('view.focus', { tile: { x: building.x, y: building.y }, minZoom: PLACING_ZOOM });
  });
  useEffect(() => {
    if (linkingId !== null) showAround(linkingId);
  }, [linkingId]);
}

/** 1 to 6 open the sections, M gives the selected army an order, Escape goes one step back. */
function useShortcuts(ui: Ui, game: GameState) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const typing = (e.target as Element).closest('input, select, textarea, dialog');
    if (e.ctrlKey || e.metaKey || e.altKey || typing) return;
    if (e.key === 'Escape') {
      if (document.querySelector(':popover-open')) return;
      if (ui.mode) ui.setMode(null);
      else if (ui.section) ui.closeSection();
      else if (ui.selection) ui.deselect();
      return;
    }
    const section = SECTIONS[Number(e.key) - 1];
    if (section) ui.toggle(section.id);
    const { selection } = ui;
    if (e.key.toLowerCase() === 'm' && selection && 'armyId' in selection) {
      if (game.armies.find((a) => a.id === selection.armyId)?.units) {
        ui.startOrder(selection.armyId);
      }
    }
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}

function Toasts({ game }: { game: GameState }) {
  return (
    <div className="toasts" role="status">
      {game.toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`toast ${t.kind}`}
          onClick={() => game.dismissToast(t.id)}
        >
          {t.kind === 'error' && <Icon name="alert" size={18} />}
          {t.message}
        </button>
      ))}
    </div>
  );
}
