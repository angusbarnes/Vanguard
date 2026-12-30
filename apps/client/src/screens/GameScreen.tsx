import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { CurrentPlayer } from '@vanguard/shared';
import { ResourceBar } from '../components/Assets';
import { GameClockDisplay } from '../components/GameClockDisplay';
import { InventoryPanel, type InventoryTab } from '../components/InventoryPanel';
import { MapStatusBar } from '../components/MapStatusBar';
import { ResearchPanel } from '../components/ResearchPanel';
import { SideNav, type NavSection } from '../components/SideNav';
import { TilePanel } from '../components/TilePanel';
import { GameBridge, type TileCoordinate } from '../game/bridge';
import { fullAt } from '../game/contents';
import { buildingDefinition } from '../game/definitions';
import type { WorldMapData } from '../game/map/WorldMapData';
import type { ConnectionStatus } from '../sockets/useRealtime';
import { useAuth } from '../state/auth';
import { useGame, type GameState } from '../state/useGame';
import { usePinnedResources, type PinnedResources } from '../state/usePinnedResources';
import { useWorld } from '../state/useWorld';

// Phaser is large (~1 MB); load it only once the player is logged in.
const PhaserGame = lazy(() =>
  import('../components/PhaserGame').then((m) => ({ default: m.PhaserGame })),
);

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnected: 'Disconnected',
};

export function GameScreen() {
  const { player } = useAuth();
  // Keyed so that switching accounts never shows the previous player's state.
  return player && <GameShell key={player.id} player={player} />;
}

/**
 * Main application shell for a logged-in player (spec 17.1): player bar on
 * top, main menu on the left, world map in the centre with floating panels,
 * and a status bar underneath.
 */
function GameShell({ player }: { player: CurrentPlayer }) {
  const { logout, retry } = useAuth();
  const world = useWorld();
  const game = useGame(player.id, retry);
  const [section, setSection] = useState<NavSection>('map');
  const [inventoryTab, setInventoryTab] = useState<InventoryTab>('resources');
  const pinned = usePinnedResources(player.id);
  const [loggingOut, setLoggingOut] = useState(false);

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="game-screen">
      <header className="hud">
        <span className="brand small">Vanguard</span>
        {world.status === 'ready' && <span className="world-name">{world.world.summary.name}</span>}
        <ResourceBar
          balances={game.balances}
          pins={pinned.pins}
          onViewAll={() => {
            setInventoryTab('resources');
            setSection('inventory');
          }}
        />
        <span className="hud-spacer" />
        {game.clock && <GameClockDisplay clock={game.clock} isAdmin={player.role === 'admin'} />}
        <span
          className={`connection ${game.connection}`}
          title="Real-time connection to the server"
        >
          <span className="dot" />
          {STATUS_LABEL[game.connection]}
        </span>
        <span className="player-name">
          {player.displayName}
          {player.role === 'admin' && <span className="badge">Admin</span>}
        </span>
        <button type="button" onClick={onLogout} disabled={loggingOut}>
          Log out
        </button>
      </header>

      <div className="game-body">
        <SideNav active={section} onSelect={setSection} />
        {world.status === 'loading' && <div className="map-area splash">Loading world…</div>}
        {world.status === 'error' && (
          <div className="map-area splash">
            <p>{world.message}</p>
            <button type="button" onClick={world.reload}>
              Try again
            </button>
          </div>
        )}
        {world.status === 'ready' && (
          <WorldView
            world={world.world}
            game={game}
            playerId={player.id}
            section={section}
            inventoryTab={inventoryTab}
            onSelectInventoryTab={setInventoryTab}
            pinned={pinned}
            onClosePanel={() => setSection('map')}
          />
        )}
      </div>

      <div className="toasts" role="status">
        {game.toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

interface WorldViewProps {
  world: WorldMapData;
  game: GameState;
  playerId: string;
  section: NavSection;
  inventoryTab: InventoryTab;
  onSelectInventoryTab: (tab: InventoryTab) => void;
  pinned: PinnedResources;
  onClosePanel: () => void;
}

/** Map, panels and status bar, wired together through the GameBridge. */
function WorldView(props: WorldViewProps) {
  const { world, game, playerId, section, onClosePanel } = props;
  const bridge = useMemo(() => new GameBridge(), []);
  const [hovered, setHovered] = useState<TileCoordinate | null>(null);
  const [selected, setSelected] = useState<TileCoordinate | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showResources, setShowResources] = useState(true);
  const { worldBuildings, ownBuildings, clock } = game;

  useEffect(() => {
    const offs = [
      bridge.on('tile.hovered', setHovered),
      bridge.on('tile.selected', setSelected),
      bridge.on('camera.zoomed', setZoom),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);

  useEffect(() => {
    bridge.emit('view.showResources', showResources);
  }, [bridge, showResources]);

  useEffect(() => {
    const full = new Map(ownBuildings.map((b) => [b.id, fullAt(b)]));
    bridge.emit(
      'view.buildings',
      worldBuildings.map((b) => ({
        id: b.id,
        buildingType: b.buildingType,
        x: b.x,
        y: b.y,
        own: b.ownerId === playerId,
        underConstruction: b.status === 'under_construction',
        startedAt: Date.parse(b.constructionStartedAt),
        completesAt: Date.parse(b.constructionCompletesAt),
        radius:
          (b.status === 'active' &&
            buildingDefinition(b.buildingType)?.effects?.protectionRadius) ||
          null,
        fullAt: full.get(b.id) ?? null,
      })),
    );
  }, [bridge, worldBuildings, ownBuildings, playerId]);

  useEffect(() => {
    if (clock) bridge.emit('view.clock', clock);
  }, [bridge, clock]);

  const selectTile = (tile: TileCoordinate | null) => {
    setSelected(tile);
    bridge.emit('view.select', tile);
  };

  return (
    <div className="world-view">
      <div className="map-column">
        <Suspense fallback={<div className="phaser-container splash">Loading map…</div>}>
          <PhaserGame world={world} bridge={bridge} />
        </Suspense>
        <MapStatusBar
          world={world}
          hovered={hovered}
          zoom={zoom}
          showResources={showResources}
          onToggleResources={() => setShowResources((s) => !s)}
          onZoomStep={(d) => bridge.emit('view.zoomStep', d)}
          onReset={() => bridge.emit('view.reset', undefined)}
        />
      </div>
      {section === 'inventory' && (
        <InventoryPanel
          game={game}
          tab={props.inventoryTab}
          onSelectTab={props.onSelectInventoryTab}
          pinned={props.pinned}
          onShowTile={selectTile}
          onClose={onClosePanel}
        />
      )}
      {section === 'research' && <ResearchPanel game={game} onClose={onClosePanel} />}
      {selected && (
        <TilePanel
          key={`${selected.x},${selected.y}`}
          tile={selected}
          world={world}
          game={game}
          playerId={playerId}
          onClose={() => selectTile(null)}
        />
      )}
    </div>
  );
}
