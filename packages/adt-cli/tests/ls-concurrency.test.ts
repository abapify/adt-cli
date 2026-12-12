import { describe, expect, it } from 'vitest';
import { createConcurrencyLimiter } from '../src/lib/commands/ls-concurrency';

describe('createConcurrencyLimiter', () => {
  it('bounds concurrent task execution', async () => {
    const limit = createConcurrencyLimiter(2);
    let active = 0;
    let maxActive = 0;

    await Promise.all(
      Array.from({ length: 12 }, () =>
        limit(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setImmediate(resolve));
          active -= 1;
        }),
      ),
    );

    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it('rejects non-positive limits', () => {
    expect(() => createConcurrencyLimiter(0)).toThrow(
      'concurrency limit must be a positive integer',
    );
  });
});
