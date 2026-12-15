import { describe, expect, it, vi } from 'vitest';
import {
  ControlPlaneBundleRuntime,
  ControlPlaneConcurrencyLeaseAllocator,
  ControlPlaneLeaseBoundOperationRunner,
  controlPlaneConcurrencyLeaseRequirements,
  type ControlPlaneConcurrencyLeaseRequirement,
  type ControlPlaneTrustedPrincipalEvidence,
} from './index';
import {
  CONTROL_PLANE_FIXTURE_NOW,
  createControlPlaneTestFixture,
} from './fixtures';

const requirement = (
  keyDigest: string,
  limit = 1,
): ControlPlaneConcurrencyLeaseRequirement =>
  Object.freeze({
    keyDigest,
    limit,
    dimension: 'sap_concurrency',
    profileId: 'fixture-profile',
  });

describe('control-plane concurrency leases', () => {
  it('acquires multi-resource leases atomically and releases exactly once', async () => {
    const allocator = new ControlPlaneConcurrencyLeaseAllocator();
    const first = await allocator.acquire([requirement('a'), requirement('b')]);
    first.release();
    first.release();
    // If double-release had a second effect, capacity would be negative and
    // this lease plus the next one could not serialize deterministically.
    const second = await allocator.acquire([
      requirement('a'),
      requirement('b'),
    ]);
    const waiting = allocator.acquire([requirement('a'), requirement('b')]);
    expect(allocator.waiting).toBe(1);
    second.release();
    const third = await waiting;
    third.release();
    expect(allocator.waiting).toBe(0);
  });

  it('copies caller-owned requirement objects before retaining them', async () => {
    const allocator = new ControlPlaneConcurrencyLeaseAllocator();
    const callerOwned = {
      keyDigest: 'mutable-a',
      limit: 1,
      dimension: 'sap_concurrency' as const,
      profileId: 'fixture-profile',
    };
    const lease = await allocator.acquire([callerOwned]);
    callerOwned.keyDigest = 'mutated-after-acquire';
    callerOwned.limit = 0;

    expect(lease.requirements).toEqual([
      expect.objectContaining({ keyDigest: 'mutable-a', limit: 1 }),
    ]);
    lease.release();
    await expect(
      allocator.acquire([requirement('mutable-a')]),
    ).resolves.toBeDefined();
  });

  it('queued cancellation consumes no lease and does not erase another grant', async () => {
    const allocator = new ControlPlaneConcurrencyLeaseAllocator();
    const held = await allocator.acquire([requirement('a')]);
    const abort = new AbortController();
    const queued = allocator.acquire([requirement('a')], abort.signal);
    const rejection = expect(queued).rejects.toMatchObject({
      name: 'AbortError',
    });
    abort.abort();
    await rejection;
    expect(allocator.waiting).toBe(0);
    held.release();
    await expect(allocator.acquire([requirement('a')])).resolves.toBeDefined();
  });

  it('re-evaluates the FIFO head after queued cancellation', async () => {
    const allocator = new ControlPlaneConcurrencyLeaseAllocator();
    const held = await allocator.acquire([requirement('a')]);
    const abort = new AbortController();
    const blocked = allocator.acquire([requirement('a')], abort.signal);
    const blockedRejection = expect(blocked).rejects.toMatchObject({
      name: 'AbortError',
    });
    const independent = allocator.acquire([requirement('b')]);
    abort.abort();
    await blockedRejection;
    const granted = await independent;
    granted.release();
    held.release();
  });

  it('composes an inner runner and releases its lease even when it throws', async () => {
    const allocator = new ControlPlaneConcurrencyLeaseAllocator();
    const innerRun = vi.fn(async () => {
      throw new Error('inner failure');
    });
    const runner = new ControlPlaneLeaseBoundOperationRunner(
      { run: innerRun },
      allocator,
      () => [requirement('a')],
    );
    await expect(runner.run(async () => undefined)).rejects.toThrow(
      'inner failure',
    );
    expect(innerRun).toHaveBeenCalledTimes(1);
    await expect(allocator.acquire([requirement('a')])).resolves.toBeDefined();
  });

  it('derives lease requirements only while bundle authority is current', () => {
    const fixture = createControlPlaneTestFixture();
    const runtime = new ControlPlaneBundleRuntime({
      deployment: fixture.validationInput.deployment,
      trustAnchors: fixture.validationInput.trustAnchors,
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      clock: () => CONTROL_PLANE_FIXTURE_NOW,
    });
    expect(
      runtime.activateBundle(fixture.bundle, {
        lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      }).activated,
    ).toBe(true);
    const trustedPrincipalEvidence: ControlPlaneTrustedPrincipalEvidence = {
      evidenceType: 'trusted-proxy',
      principal: {
        kind: 'person',
        issuer: 'https://issuer.example.test',
        subject: 'subject-1',
        tenant: 'tenant-fixture',
      },
      authenticatedAt: '2026-12-14T11:50:00Z',
    };
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence,
    });
    const input = {
      snapshot,
      runtimeSurface: 'mcp_http' as const,
      kind: 'sap_concurrency' as const,
      deployment: fixture.validationInput.deployment,
      runtimeInstanceId: 'lease-test-instance',
    };

    expect(
      controlPlaneConcurrencyLeaseRequirements({
        ...input,
        now: CONTROL_PLANE_FIXTURE_NOW,
      }).length,
    ).toBeGreaterThan(0);
    const rotatedEvidenceSnapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: {
        ...trustedPrincipalEvidence,
        principal: {
          ...trustedPrincipalEvidence.principal,
          credentialAssurance: 'rotated-assurance',
        },
      },
    });
    expect(
      controlPlaneConcurrencyLeaseRequirements({
        ...input,
        snapshot: rotatedEvidenceSnapshot,
        now: CONTROL_PLANE_FIXTURE_NOW,
      }).length,
    ).toBeGreaterThan(0);
    expect(
      controlPlaneConcurrencyLeaseRequirements({
        ...input,
        now: '2026-12-14T13:30:00Z',
      }),
    ).toEqual([]);
  });
});
