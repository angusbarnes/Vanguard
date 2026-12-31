import { AuthScreen } from './screens/AuthScreen';
import { GameScreen } from './screens/GameScreen';
import { useAuth } from './state/auth';

export function App() {
  const { status, retry } = useAuth();

  switch (status) {
    case 'loading':
      return <div className="splash">Loading…</div>;
    case 'error':
      return (
        <div className="splash">
          <p>Cannot reach the server.</p>
          <button type="button" className="btn" onClick={retry}>
            Try again
          </button>
        </div>
      );
    case 'anonymous':
      return <AuthScreen />;
    case 'authenticated':
      return <GameScreen />;
  }
}
