export function createConcurrencyLimiter(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error('concurrency limit must be a positive integer');
  }

  let active = 0;
  const waiting: Array<() => void> = [];

  return async function limitConcurrency<T>(
    task: () => Promise<T>,
  ): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}
