import type { CatchUpState } from '@vanguard/shared';
import { timerKey, type Timer } from './timers';

/** After this many failures a timer is set aside until the server starts again. */
export const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 5_000;

export type OnFailure = (error: unknown, timer: Timer, willRetry: boolean) => void;

/** What the server remembers about timers between turns (spec 19.2). Nothing of it is stored. */
export class TimerDesk {
  /** Set while there is so much to catch up on that players have to wait. */
  catchingUp: CatchUpState | null = null;
  /** Told about every failure. The server writes it into its log. */
  onFailure: OnFailure = () => undefined;

  /** `retryAt` in real time, ms. */
  private readonly failures = new Map<string, { attempts: number; retryAt: number }>();

  /** Whether others go first, because it failed a moment ago or too often. */
  passesOver(timer: Timer, realNow: number): boolean {
    const failure = this.failures.get(timerKey(timer));
    return failure !== undefined && failure.retryAt > realNow;
  }

  succeeded(timer: Timer): void {
    this.failures.delete(timerKey(timer));
  }

  /** Waits longer after each failure. Returns whether it will be tried again. */
  failed(timer: Timer, realNow: number): boolean {
    const key = timerKey(timer);
    const attempts = (this.failures.get(key)?.attempts ?? 0) + 1;
    const willRetry = attempts < MAX_ATTEMPTS;
    const retryAt = willRetry ? realNow + RETRY_BASE_MS * 2 ** (attempts - 1) : Infinity;
    this.failures.set(key, { attempts, retryAt });
    return willRetry;
  }
}
