/**
 * Dependency-free FIFO asynchronous semaphore for bounding concurrent
 * SAP-bound logical operations.
 *
 * Excess callers queue in memory rather than failing. The primitive is
 * deliberately transport-level: it has no MCP, retry, cost, or distributed
 * fairness policy.
 */
interface SemaphoreWaiter {
  grant: () => void;
  cancel: () => void;
}

function semaphoreAbortError(signal: AbortSignal | undefined): Error {
  const reason = signal?.reason;
  if (reason instanceof Error && reason.name === 'AbortError') return reason;
  const message =
    reason instanceof Error
      ? reason.message
      : 'The semaphore wait was aborted.';
  const error = new Error(message, { cause: reason });
  error.name = 'AbortError';
  return error;
}

export class SapRequestSemaphore {
  private active = 0;
  private readonly maximum: number;
  private readonly queue: SemaphoreWaiter[] = [];

  constructor(max: number) {
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new RangeError(
        `SAP request semaphore max must be a positive safe integer, got ${max}`,
      );
    }
    this.maximum = max;
  }

  /** Number of currently active slots. */
  get inflight(): number {
    return this.active;
  }

  /** Number of callers waiting for a slot. */
  get waiting(): number {
    return this.queue.length;
  }

  /**
   * Acquire a slot. Resolves immediately when available; otherwise waits in
   * FIFO order. A caller aborted while still queued is removed and never
   * receives a slot.
   */
  async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw semaphoreAbortError(signal);
    if (this.active < this.maximum) {
      this.active += 1;
      return;
    }
    return await this.enqueueWaiter(signal);
  }

  private enqueueWaiter(signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const entry: SemaphoreWaiter = {
        grant: () => {
          cleanup();
          // Ownership of the released slot transfers directly to this waiter;
          // `active` therefore remains unchanged while FIFO order is preserved.
          resolve();
        },
        cancel: () => {
          const index = this.queue.indexOf(entry);
          if (index < 0) return;
          this.queue.splice(index, 1);
          cleanup();
          reject(semaphoreAbortError(signal));
        },
      };
      const cleanup = () => {
        signal?.removeEventListener('abort', entry.cancel);
      };

      this.queue.push(entry);
      signal?.addEventListener('abort', entry.cancel, { once: true });
      if (signal?.aborted) entry.cancel();
    });
  }

  /**
   * Release one active slot, transferring it directly to the next waiter when
   * one exists. Releasing without an active slot is a usage error.
   */
  release(): void {
    if (this.active <= 0) {
      throw new Error('SAP request semaphore release without an active slot');
    }
    const next = this.queue.shift();
    if (next) {
      next.grant();
      return;
    }
    this.active -= 1;
  }

  /** Run work inside a semaphore slot with exactly-once release. */
  async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      if (signal?.aborted) throw semaphoreAbortError(signal);
      return await fn();
    } finally {
      this.release();
    }
  }
}
