import { lazy, Suspense, useState } from 'react';
import { useRealtime, type ConnectionStatus } from '../sockets/useRealtime';
import { useAuth } from '../state/auth';

// Phaser is large (~1 MB); load it only once the player is logged in.
const PhaserGame = lazy(() =>
  import('../components/PhaserGame').then((m) => ({ default: m.PhaserGame })),
);

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnected: 'Disconnected',
};

/** The main application shell for a logged-in player: HUD bar plus the Phaser view. */
export function GameScreen() {
  const { player, logout, retry } = useAuth();
  const realtime = useRealtime(Boolean(player), retry);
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
      <Suspense fallback={<div className="phaser-container splash">Loading map…</div>}>
        <PhaserGame />
      </Suspense>
    </div>
  );
}
