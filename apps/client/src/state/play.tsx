import { createContext, use } from 'react';
import type { GameClock } from '@vanguard/game-engine';
import type { WorldMapData } from '../game/map/WorldMapData';
import type { GameState } from './useGame';
import { useCommand } from './useCommand';
import { useGameTime, useRealTime } from './useGameTime';

/** What every part of the game screen works with. */
export interface Play {
  game: GameState;
  /** Known by the time anything is shown. */
  clock: GameClock;
  world: WorldMapData;
  playerId: string;
}

const PlayContext = createContext<Play | null>(null);
export const PlayProvider = PlayContext;

export function usePlay(): Play {
  const play = use(PlayContext);
  if (!play) throw new Error('usePlay needs a PlayProvider');
  return play;
}

/** The game time in ms, updated about once a second. */
export const useNow = (): number => useGameTime(usePlay().clock);

/** The server's real time in ms, for what does not follow the speed of the game. */
export const useRealNow = (): number => useRealTime(usePlay().game.realTimeOffset);

/**
 * Gives a command and reports a failure as a message on the screen. For buttons
 * that have no form beside them to show an error in.
 */
export function useAct() {
  const { notify } = usePlay().game;
  const { busy, run } = useCommand();
  const act = (command: () => Promise<unknown>) =>
    run(() =>
      command().catch((e: unknown) =>
        notify(e instanceof Error ? e.message : 'Something went wrong.', 'error'),
      ),
    );
  return { busy, act };
}
