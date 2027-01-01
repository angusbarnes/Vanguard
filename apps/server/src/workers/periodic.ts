/**
 * Minimal periodic task runner for the background worker (spec 19.3).
 *
 * Each task runs on its own interval; a task never overlaps with itself, and a
 * failure is logged without stopping the worker. Intervals are wall-clock
 * scheduling of *infrastructure*; game rules executed by tasks must still use
 * game-clock time. Anything that happens at a moment in game time belongs in
 * the timers of the world (spec 19.2), which itself runs as one of these tasks.
 */
export interface PeriodicTask {
  name: string;
  intervalMs: number;
  /** Run once immediately on start, rather than waiting one interval. */
  runOnStart?: boolean;
  run: () => Promise<void>;
}

export interface TaskLogger {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export class PeriodicTaskRunner {
  private timers: NodeJS.Timeout[] = [];
  private running = new Map<string, Promise<void>>();

  constructor(
    private readonly tasks: PeriodicTask[],
    private readonly log: TaskLogger,
  ) {}

  start(): void {
    for (const task of this.tasks) {
      if (task.runOnStart) void this.execute(task);
      this.timers.push(setInterval(() => void this.execute(task), task.intervalMs));
      this.log.info({ task: task.name, intervalMs: task.intervalMs }, 'Periodic task scheduled');
    }
  }

  /** Stops scheduling new runs and waits for in-flight runs to finish. */
  async stop(): Promise<void> {
    this.timers.forEach(clearInterval);
    this.timers = [];
    await Promise.allSettled(this.running.values());
  }

  private async execute(task: PeriodicTask): Promise<void> {
    if (this.running.has(task.name)) return; // previous run still in progress
    const run = task
      .run()
      .catch((err: unknown) => this.log.error({ err, task: task.name }, 'Periodic task failed'))
      .finally(() => this.running.delete(task.name));
    this.running.set(task.name, run);
    await run;
  }
}
