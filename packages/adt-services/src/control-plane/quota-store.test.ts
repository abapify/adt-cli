import { describe, expect, it } from 'vitest';
import {
  ControlPlaneQuotaStoreUnavailableError,
  InMemoryControlPlaneQuotaStore,
  type ControlPlaneQuotaReservationPart,
} from './index';

function part(index: number): ControlPlaneQuotaReservationPart {
  return Object.freeze({
    bucketKeyDigest: `bucket-${index}`,
    dimension: 'invocation_dispatch',
    profileId: 'quota-default',
    limit: 100,
    windowStartSeconds: 0,
    windowSeconds: 60,
    cost: 1,
  });
}

describe('control-plane quota store bounded capacity', () => {
  it('fails closed at deterministic bucket capacity without evicting live allowance or partially consuming', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    const fillingParts = Array.from({ length: 4096 }, (_, index) =>
      part(index),
    );
    await expect(
      store.consumeAtomically(fillingParts, '1970-01-01T00:00:10Z'),
    ).resolves.toMatchObject({ admitted: true });

    await expect(
      store.consumeAtomically([part(4096)], '1970-01-01T00:00:11Z'),
    ).rejects.toBeInstanceOf(ControlPlaneQuotaStoreUnavailableError);

    // Existing live buckets remain usable; capacity protection must not evict
    // or reset their allowance to make room for later keys.
    await expect(
      store.consumeAtomically([part(0)], '1970-01-01T00:00:12Z'),
    ).resolves.toMatchObject({ admitted: true });
  });
});
