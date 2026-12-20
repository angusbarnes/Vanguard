import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { MapStatusBar } from '../components/MapStatusBar';
import { SideNav } from '../components/SideNav';
import { TilePanel } from '../components/TilePanel';
import { GameBridge, type TileCoordinate } from '../game/bridge';
import type { WorldMapData } from '../game/map/WorldMapData';
import { useRealtime, type ConnectionStatus } from '../sockets/useRealtime';
import { useAuth } from '../state/auth';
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

/**
 * Main application shell for a logged-in player (spec 17.1): player bar on
 * top, main menu on the left, world map in the centre, inspector on the right
 * and a status bar underneath.
 */
export function GameScreen() {
  const { player, logout, retry } = useAuth();
  const realtime = useRealtime(Boolean(player), retry);
  const world = useWorld();
  const [loggingOut, setLoggingOut] = useState(false);

  if (!player) return null;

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
        <span className="hud-spacer" />
        <span
          className={`connection ${realtime.status}`}
          title="Real-time connection to the server"
        >
          <span className="dot" />
          {STATUS_LABEL[realtime.status]}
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
        <SideNav />
        {world.status === 'loading' && <div className="map-area splash">Loading world…</div>}
        {world.status === 'error' && (
          <div className="map-area splash">
            <p>{world.message}</p>
            <button type="button" onClick={world.reload}>
              Try again
            </button>
          </div>
        )}
        {world.status === 'ready' && <WorldView world={world.world} />}
      </div>
    </div>
  );
}

/** Map, inspector and status bar, wired together through the GameBridge. */
function WorldView({ world }: { world: WorldMapData }) {
  const bridge = useMemo(() => new GameBridge(), []);
  const [hovered, setHovered] = useState<TileCoordinate | null>(null);
  const [selected, setSelected] = useState<TileCoordinate | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showResources, setShowResources] = useState(true);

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

  const clearSelection = () => {
    setSelected(null);
    bridge.emit('view.select', null);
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
      {selected && (
        <TilePanel key={`${selected.x},${selected.y}`} tile={selected} onClose={clearSelection} />
      )}
    </div>
  );
}
