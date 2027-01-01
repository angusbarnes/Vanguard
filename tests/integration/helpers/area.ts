import { CHUNK_SIZE, type AreaRequest, type AreaUpdate, type Army } from '@vanguard/shared';
import { applyUpdate, NOTHING_AROUND } from '../../../apps/client/src/game/surroundings';
import { AreaFeed } from '../../../apps/server/src/visibility/feed';
import { getWorldByKey } from '../../../apps/server/src/world/service';
import { GAME_WORLD_KEY, type TestPlayer } from './game';
import type { TestApp } from './test-app';

const LOOK: AreaRequest = { chunks: [], far: false, follow: [], fresh: false };

/** A client without a socket: it asks like the real one, and keeps what it is told like the real one. */
export async function openMap(t: TestApp, player: TestPlayer) {
  const world = await getWorldByKey(t.ctx.db, GAME_WORLD_KEY);
  const feed = new AreaFeed(t.ctx, (error) => {
    throw error;
  });
  const updates: AreaUpdate[] = [];
  let claims = 0;
  let around = NOTHING_AROUND;
  const stop = t.ctx.live.onChanges((changes) => feed.changed(changes));
  const { watch } = feed.join(world.id, player.id, {
    update: (update) => {
      // As it goes over the wire.
      const sent = JSON.parse(JSON.stringify(update)) as AreaUpdate;
      updates.push(sent);
      around = applyUpdate(around, sent);
    },
    claimsChanged: () => claims++,
  });
  const everywhere = Array.from(
    { length: Math.ceil(world.width / CHUNK_SIZE) * Math.ceil(world.height / CHUNK_SIZE) },
    (_, i) => ({
      x: i % Math.ceil(world.width / CHUNK_SIZE),
      y: Math.floor(i / Math.ceil(world.width / CHUNK_SIZE)),
    }),
  );
  return {
    look: (request: Partial<AreaRequest>) => watch({ ...LOOK, ...request }),
    lookEverywhere: () => watch({ ...LOOK, chunks: everywhere, fresh: true }),
    around: () => around,
    claimsChanged: () => claims,
    /** What came since this was asked last. */
    news: () => updates.splice(0),
    close: stop,
  };
}

/** What a player sees of all others while looking at the whole map. */
export async function seenBy(t: TestApp, player: TestPlayer) {
  const map = await openMap(t, player);
  await map.lookEverywhere();
  map.close();
  return map.around();
}

/** All armies as a player sees them: their own, and those of others. */
export async function armiesFor(t: TestApp, player: TestPlayer): Promise<Army[]> {
  const own = (await player.request('GET', '/api/armies')).json().armies as Army[];
  return [...own, ...(await seenBy(t, player)).armies.values()].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  );
}
