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

function highLimitPart(): ControlPlaneQuotaReservationPart {
  return Object.freeze({ ...part(0), limit: 1_000_000 });
}

describe('control-plane quota store bounded capacity', () => {
  it('fails closed at deterministic bucket capacity without evicting live allowance or partially consuming', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    const fillingParts = Array.from({ length: 4096 }, (_, index) =>
      part(index),
    );
    await expect(
      store.consumeAtomically({
        parts: fillingParts,
        now: '1970-01-01T00:00:10Z',
      }),
    ).resolves.toMatchObject({ admitted: true });

    await expect(
      store.consumeAtomically({
        parts: [part(4096)],
        now: '1970-01-01T00:00:11Z',
      }),
    ).rejects.toBeInstanceOf(ControlPlaneQuotaStoreUnavailableError);

    // Existing live buckets remain usable; capacity protection must not evict
    // or reset their allowance to make room for later keys.
    await expect(
      store.consumeAtomically({
        parts: [part(0)],
        now: '1970-01-01T00:00:12Z',
      }),
    ).resolves.toMatchObject({ admitted: true });
  });

  it('rejects an empty reservation rather than creating untracked allowance', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    await expect(
      store.reserveAtomically({
        reservationId: 'empty-reservation',
        parts: [],
        expiresAt: '1970-01-01T00:01:00Z',
        now: '1970-01-01T00:00:00Z',
      }),
    ).rejects.toThrow('parts must not be empty');
  });

  it('does not poison the monotone transaction clock with invalid reservation input', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    await expect(
      store.reserveAtomically({
        reservationId: 'invalid-reservation',
        parts: [],
        expiresAt: '1970-01-01T01:01:00Z',
        now: '1970-01-01T01:00:00Z',
      }),
    ).rejects.toThrow('parts must not be empty');

    await expect(
      store.consumeAtomically({
        parts: [part(0)],
        now: '1970-01-01T00:00:00Z',
      }),
    ).resolves.toMatchObject({ admitted: true });
  });

  it('rejects caller-computed fixed-window input that expired before transaction execution', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    const result = await store.consumeAtomically({
      parts: [part(0)],
      now: '1970-01-01T00:00:50Z',
      transactionNow: () => '1970-01-01T00:01:01Z',
    });

    expect(result).toMatchObject({
      admitted: false,
      transactionExpired: true,
    });
  });

  it('retains immutable reservation parts rather than caller-owned arrays', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    const mutablePart = { ...part(0), cost: 50 };
    const mutableParts = [mutablePart];
    await expect(
      store.reserveAtomically({
        reservationId: 'mutable-parts-reservation',
        parts: mutableParts,
        expiresAt: '1970-01-01T00:01:00Z',
        now: '1970-01-01T00:00:00Z',
      }),
    ).resolves.toMatchObject({ reserved: true });

    mutableParts.length = 0;
    await expect(
      store.voidReservation({
        reservationId: 'mutable-parts-reservation',
        reason: 'voided_after_cancellation',
        transactionNow: () => '1970-01-01T00:00:10Z',
      }),
    ).resolves.toBe(true);

    await expect(
      store.reserveAtomically({
        reservationId: 'replacement-reservation',
        parts: [{ ...part(0), cost: 100 }],
        expiresAt: '1970-01-01T00:01:00Z',
        now: '1970-01-01T00:00:11Z',
      }),
    ).resolves.toMatchObject({ reserved: true });
  });

  it('fails closed at deterministic outstanding reservation capacity', async () => {
    const store = new InMemoryControlPlaneQuotaStore();
    for (let index = 0; index < 4096; index += 1) {
      await expect(
        store.reserveAtomically({
          reservationId: `reservation-${index}`,
          parts: [highLimitPart()],
          expiresAt: '1970-01-01T00:01:00Z',
          now: '1970-01-01T00:00:00Z',
        }),
      ).resolves.toMatchObject({ reserved: true });
    }

    await expect(
      store.reserveAtomically({
        reservationId: 'reservation-capacity-excess',
        parts: [highLimitPart()],
        expiresAt: '1970-01-01T00:01:00Z',
        now: '1970-01-01T00:00:00Z',
      }),
    ).rejects.toBeInstanceOf(ControlPlaneQuotaStoreUnavailableError);
  });
});
