import { socketRooms, type CatchUpState } from '@vanguard/shared';
import { AppError } from '../api/errors';
import { getGameTime } from '../clock/service';
import type { GameContext } from '../context';
import { changeWorld, runRoutine } from '../world/queue';
import type { OnFailure } from './desk';
import { timerHandlers, type TimerHandlers } from './handlers';
import { findDueTimer, timerKey, type Timer } from './timers';

/**
 * Makes everything happen that is due (spec 19.2), in one fixed order and each
 * in a turn of its own. That also changes what the timer was read from, so after
 * a crash it has either happened or is still due.
 */

/** How long players or a command wait before they are told that the world is catching up, in ms. */
const PATIENCE_MS = 1_000;
const REPORT_EVERY_MS = 500;

const CATCHING_UP = 'WORLD_CATCHING_UP';
/** Whether a command was refused only because of that. */
export const isCatchingUp = (error: unknown): boolean =>
  error instanceof AppError && error.code === CATCHING_UP;

export interface ProcessorOptions {
  /** Upper bound per call, so shutdown is never kept waiting for long. */
  maxTimers?: number;
  handlers?: TimerHandlers;
  onFailure?: OnFailure;
  patienceMs?: number;
}

/**
 * Processes everything that is due, taking a turn for each. Returns how many
 * succeeded. If it takes long, players see how far it is.
 */
export async function processDueTimers(
  ctx: GameContext,
  worldId: string,
  options: ProcessorOptions = {},
): Promise<number> {
  const startedAt = performance.now();
  let reportedAt = -Infinity;
  let processed = 0;
  for (let i = 0; i < (options.maxTimers ?? 500); i++) {
    const outcome = await ctx.queue.run(() =>
      processNext(ctx, worldId, ctx.wallClock.now().getTime(), options),
    );
    if (outcome === 'idle') {
      if (ctx.timers.catchingUp) tellCatchUp(ctx, worldId, null);
      break;
    }
    if (outcome === 'failed') continue;
    processed++;
    const time = performance.now();
    const isLong = time - startedAt > (options.patienceMs ?? PATIENCE_MS);
    if ((isLong || ctx.timers.catchingUp) && time - reportedAt > REPORT_EVERY_MS) {
      reportedAt = time;
      tellCatchUp(ctx, worldId, await progress(ctx, worldId, outcome));
    }
  }
  return processed;
}

/**
 * The same for a command, within its turn. If that takes too long the command
 * is refused, but what was done until then has happened.
 */
export async function finishOverdue(
  ctx: GameContext,
  worldId: string,
  realNow: number,
  { patienceMs = PATIENCE_MS, ...options }: ProcessorOptions = {},
): Promise<void> {
  const deadline = performance.now() + patienceMs;
  while ((await processNext(ctx, worldId, realNow, options)) !== 'idle') {
    if (performance.now() > deadline) {
      throw new AppError(
        503,
        CATCHING_UP,
        'The world is catching up on what happened while the server was away. Try again in a moment.',
      );
    }
  }
}

/** One timer, within a turn. Returns it once it is done. */
async function processNext(
  ctx: GameContext,
  worldId: string,
  realNow: number,
  options: ProcessorOptions,
): Promise<Timer | 'idle' | 'failed'> {
  const { handlers = timerHandlers, onFailure = ctx.timers.onFailure } = options;
  await ctx.memory.load(ctx.db);
  const timer = await findDueTimer(ctx, ctx.db, worldId, realNow, (t) =>
    ctx.timers.passesOver(t, realNow),
  );
  if (!timer) return 'idle';

  const { handle, moveOn, isRoutine } = handlers[timer.type];
  const change = isRoutine ? runRoutine : changeWorld;
  const event = {
    worldId,
    entityId: timer.entityId,
    dueGameTime: timer.gameTime,
    dueRealTime: timer.realTime,
  };
  try {
    await change(ctx, async (tx) => {
      await handle(ctx, tx, event);
      await moveOn?.(ctx, tx, event);
      const next = await findDueTimer(ctx, tx, worldId, realNow);
      // It would be due for ever, and nothing after it would happen.
      if (next && timerKey(next) === timerKey(timer)) throw new Error('The timer is still due');
    });
    ctx.timers.succeeded(timer);
    return timer;
  } catch (error) {
    const willRetry = ctx.timers.failed(timer, realNow);
    onFailure(error, timer, willRetry);
    // One bad occurrence must not end what repeats for good.
    if (!willRetry && moveOn) await changeWorld(ctx, (tx) => moveOn(ctx, tx, event));
    return 'failed';
  }
}

async function progress(ctx: GameContext, worldId: string, timer: Timer): Promise<CatchUpState> {
  const until = await ctx.queue.run(async () => {
    await ctx.memory.load(ctx.db);
    return getGameTime(ctx, ctx.db, worldId);
  });
  const iso = (time: number) => new Date(time).toISOString();
  const from = ctx.timers.catchingUp?.from ?? iso(timer.gameTime);
  return { from, reached: iso(timer.gameTime), until: iso(until) };
}

function tellCatchUp(ctx: GameContext, worldId: string, state: CatchUpState | null): void {
  ctx.timers.catchingUp = state;
  ctx.live.send([
    { room: socketRooms.world(worldId), event: 'world.catchup.changed', payload: { state } },
  ]);
}
