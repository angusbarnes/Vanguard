import { useEffect } from 'react';
import type { WorldMapData } from '../game/map/WorldMapData';
import type { Ui } from './ui';
import type { GameState } from './useGame';

/** While the map moves, the server is not asked more often than this. */
const SETTLE_MS = 80;

/** What is selected, or about to be attacked: news about it is wanted wherever it goes. */
function followedBy({ selection, dialog, mode }: Ui): string[] {
  const ids = new Set<string>();
  if (selection && 'armyId' in selection) ids.add(selection.armyId);
  if (selection && 'convoyId' in selection) ids.add(selection.convoyId);
  const mission = dialog?.kind === 'mission' ? dialog.mission : null;
  if (mission?.type === 'attack') ids.add(mission.buildingId);
  if (mission?.type === 'pursue') ids.add(mission.armyId);
  if (mission?.type === 'raid' || mission?.type === 'escort') ids.add(mission.convoyId);
  const target = mode?.kind === 'order' ? mode.target : null;
  if (target?.armyId) ids.add(target.armyId);
  if (target?.convoyId) ids.add(target.convoyId);
  return [...ids].slice(0, 4);
}

/** Tells the server which part of the map is looked at, whenever that changes (spec 21.1). */
export function useArea(world: WorldMapData, watch: GameState['watch'], ui: Ui): void {
  const followed = followedBy(ui).join();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => watch({ ...world.watched(), follow: followed === '' ? [] : followed.split(',') }),
        SETTLE_MS,
      );
    };
    ask();
    const stop = world.onLook(ask);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [world, watch, followed]);
}
