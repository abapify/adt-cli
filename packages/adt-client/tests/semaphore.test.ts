import { describe, expect, it, vi } from 'vitest';
import { SapRequestSemaphore } from '../src/utils/semaphore';

type DeferredResolve<T> = undefined extends T
  ? (value?: T | PromiseLike<T>) => void
  : (value: T | PromiseLike<T>) => void;

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: DeferredResolve<T>;
  reject: (error: unknown) => void;
} {
  let resolve!: DeferredResolve<T>;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res as DeferredResolve<T>;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SapRequestSemaphore', () => {
  it('validates a positive safe-integer maximum', () => {
    for (const max of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new SapRequestSemaphore(max)).toThrow(RangeError);
    }
    expect(() => new SapRequestSemaphore(1)).not.toThrow();
  });

  it('grants queued waiters in exact FIFO order and exposes state', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const order: string[] = [];

    await semaphore.acquire();
    expect(semaphore.inflight).toBe(1);

    const second = (async () => {
      await semaphore.acquire();
      order.push('second');
      semaphore.release();
    })();
    const third = (async () => {
      await semaphore.acquire();
      order.push('third');
      semaphore.release();
    })();

    expect(semaphore.waiting).toBe(2);
    semaphore.release();

    await second;
    expect(order).toEqual(['second']);
    await third;
    expect(order).toEqual(['second', 'third']);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('enforces maximum concurrency across concurrent run operations', async () => {
    const semaphore = new SapRequestSemaphore(2);
    const gates = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    let resolveWhenTwoStarted!: () => void;
    const twoStarted = new Promise<void>((resolve) => {
      resolveWhenTwoStarted = resolve;
    });

    const running = gates.map((gate, index) =>
      semaphore.run(async () => {
        started.push(index);
        if (started.length === 2) resolveWhenTwoStarted();
        await gate.promise;
        return index;
      }),
    );

    await twoStarted;
    expect(started).toEqual([0, 1]);
    expect(semaphore.inflight).toBe(2);
    expect(semaphore.waiting).toBe(1);

    gates[0].resolve();
    gates[1].resolve();
    await running[0];
    await running[1];
    gates[2].resolve();
    await running[2];

    expect(started).toEqual([0, 1, 2]);
    expect(semaphore.inflight).toBe(0);
  });

  it('releases exactly once when guarded work throws', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const release = vi.spyOn(semaphore, 'release');
    const failure = new Error('guarded failure');

    await expect(
      semaphore.run(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(release).toHaveBeenCalledTimes(1);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('removes an aborted queued waiter and never runs guarded work', async () => {
    const semaphore = new SapRequestSemaphore(1);
    await semaphore.acquire();
    const abortController = new AbortController();
    let ran = false;

    const queued = semaphore.run(async () => {
      ran = true;
    }, abortController.signal);
    expect(semaphore.waiting).toBe(1);

    abortController.abort(new Error('execution deadline exceeded'));
    await expect(queued).rejects.toMatchObject({
      name: 'AbortError',
      message: 'execution deadline exceeded',
    });

    expect(ran).toBe(false);
    expect(semaphore.waiting).toBe(0);
    expect(semaphore.inflight).toBe(1);
    semaphore.release();
    expect(semaphore.inflight).toBe(0);
  });

  it('preserves FIFO order for remaining waiters after a cancellation', async () => {
    const semaphore = new SapRequestSemaphore(1);
    await semaphore.acquire();
    const order: string[] = [];
    const cancelledController = new AbortController();

    const cancelled = semaphore.run(async () => {
      order.push('cancelled');
    }, cancelledController.signal);
    const firstRemaining = semaphore.run(async () => {
      order.push('first');
      return 'first';
    });
    const secondRemaining = semaphore.run(async () => {
      order.push('second');
      return 'second';
    });

    cancelledController.abort(new Error('cancelled deadline'));
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    expect(semaphore.waiting).toBe(2);

    semaphore.release();
    await expect(firstRemaining).resolves.toBe('first');
    await expect(secondRemaining).resolves.toBe('second');

    expect(order).toEqual(['first', 'second']);
  });

  it('rejects immediate acquisition for an already aborted signal', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const abortController = new AbortController();
    abortController.abort(new Error('already done'));

    await expect(
      semaphore.acquire(abortController.signal),
    ).rejects.toMatchObject({
      name: 'AbortError',
      message: 'already done',
    });
    expect(semaphore.inflight).toBe(0);
  });

  it('fails loudly when release is called without an active slot', () => {
    const semaphore = new SapRequestSemaphore(1);
    expect(() => semaphore.release()).toThrow(/without an active slot/u);
  });
});
