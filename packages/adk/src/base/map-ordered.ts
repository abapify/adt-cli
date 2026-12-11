/**
 * Map values with bounded concurrency while preserving input order.
 * Workers share the index cursor through JavaScript's single-threaded event loop.
 * A worker failure stops additional items from being scheduled; already-running
 * sibling work is not cancelled.
 */
export async function mapOrdered<T, R>(
  values: readonly T[],
  concurrency: number,
  worker: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  let stopped = false;
  const workers = Array.from(
    { length: Math.min(concurrency, values.length) },
    async () => {
      while (!stopped && nextIndex < values.length) {
        const index = nextIndex;
        nextIndex += 1;
        const value = values[index];
        if (value === undefined) continue;
        try {
          results[index] = await worker(value);
        } catch (error) {
          stopped = true;
          throw error;
        }
      }
    },
  );
  await Promise.all(workers);
  return results;
}
