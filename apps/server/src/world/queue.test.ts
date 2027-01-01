import { describe, expect, it } from 'vitest';
import { WorldQueue } from './queue';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the queue of the world', () => {
  it('runs one turn at a time, in the order they came', async () => {
    const queue = new WorldQueue();
    const log: string[] = [];
    const turn = (name: string, ms: number) =>
      queue.run(async () => {
        log.push(`${name} begins`);
        await pause(ms);
        log.push(`${name} ends`);
        return name;
      });
    expect(await Promise.all([turn('slow', 20), turn('quick', 0)])).toEqual(['slow', 'quick']);
    expect(log).toEqual(['slow begins', 'slow ends', 'quick begins', 'quick ends']);
  });

  it('goes on after a turn that failed', async () => {
    const queue = new WorldQueue();
    const failed = queue.run(() => Promise.reject(new Error('refused')));
    const next = queue.run(async () => 'done');
    await expect(failed).rejects.toThrow('refused');
    expect(await next).toBe('done');
  });

  it('refuses a turn inside a turn, which would wait for ever', async () => {
    const queue = new WorldQueue();
    await expect(queue.run(() => queue.run(async () => 1))).rejects.toThrow('cannot wait');
    expect(await queue.run(async () => 2)).toBe(2);
  });

  it('refuses what has not begun while it is closed', async () => {
    const queue = new WorldQueue();
    const running = queue.run(() => pause(10));
    const waiting = queue.run(async () => 'never');
    await pause(0); // The first has begun by now.
    queue.close('Busy elsewhere.');
    await running;
    await expect(waiting).rejects.toMatchObject({ statusCode: 503 });
    queue.open();
    expect(await queue.run(async () => 'again')).toBe('again');
  });
});
