import { describe, expect, it } from 'vitest';
import {
  ControlPlaneBundleRuntime,
  ControlPlaneQuotaAccountant,
  InMemoryControlPlaneQuotaStore,
  controlPlaneInvocationsAreMutationRelevant,
  ControlPlaneSapNetworkStartAdmissionRunner,
  ControlPlaneSapNetworkStartDeniedError,
  type ControlPlaneAuthorizationSnapshot,
  type ControlPlaneQuotaAdmissionInput,
  type ControlPlaneTrustedPrincipalEvidence,
} from './index';
import { MockDistributedControlPlaneQuotaStore } from './quota-store-mock';
import {
  createControlPlaneTestFixture,
  CONTROL_PLANE_FIXTURE_NOW,
} from './fixtures';
import type { WriteSafetyOperationInvocation } from '../write-safety/policy-types';

const clone = <T>(value: T): T => structuredClone(value);

type Fixture = ReturnType<typeof createControlPlaneTestFixture>;

function mutableClock(initial = CONTROL_PLANE_FIXTURE_NOW) {
  let current = initial;
  return {
    clock: () => current,
    set(value: string) {
      current = value;
    },
    addSeconds(seconds: number) {
      current = new Date(Date.parse(current) + seconds * 1000).toISOString();
    },
  };
}

function createRuntime(
  fixture: Fixture,
  clock: () => string,
  bundle: unknown = fixture.bundle,
) {
  const runtime = new ControlPlaneBundleRuntime({
    deployment: fixture.validationInput.deployment,
    trustAnchors: fixture.validationInput.trustAnchors,
    implementationCeilingMaxima: {
      ...fixture.validationInput.implementationCeilingMaxima,
      sap_concurrency: 1000,
      sap_request_rate: 1000,
      mutation_admission: 1000,
      session_concurrency: 1000,
      edge_admission_rate: 1000,
      queue_occupancy: 1000,
      queue_wait: 1000,
    },
    clock,
  });
  const activation = runtime.activateBundle(bundle, {
    lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
  });
  expect(activation.activated).toBe(true);
  return runtime;
}

function fixturePrincipalEvidence(
  subject = 'subject-1',
): ControlPlaneTrustedPrincipalEvidence {
  return {
    evidenceType: 'trusted-proxy',
    principal: {
      kind: 'person',
      issuer: 'https://issuer.example.test',
      subject,
      tenant: 'tenant-fixture',
    },
    authenticatedAt: '2026-12-14T11:50:00Z',
  };
}

function createSnapshot(
  fixture: Fixture,
  clock: () => string,
  bundle: unknown = fixture.bundle,
  principalSubject = 'subject-1',
) {
  const runtime = createRuntime(fixture, clock, bundle);
  return runtime.createAuthorizationSnapshot({
    trustedPrincipalEvidence: fixturePrincipalEvidence(principalSubject),
  });
}

function signedMutation(
  fixture: Fixture,
  mutate: (unsigned: Record<string, unknown>) => void,
): Record<string, unknown> {
  const unsigned = clone(fixture.unsignedBundle);
  mutate(unsigned);
  return fixture.signBundle(unsigned);
}

function payloadsOf(unsigned: Record<string, unknown>) {
  return unsigned.payloads as {
    serverCeilings: {
      profiles: {
        profileId: string;
        ceilings: Record<string, unknown>[];
      }[];
    };
    quotaPolicy: {
      profiles: {
        profileId: string;
        dimensions: Record<string, unknown>[];
      }[];
      weightedCosts: Record<string, unknown>[];
    };
  };
}

const INERT_CEILING = {
  dimension: 'invocation_dispatch',
  limit: 100,
  windowSeconds: 60,
  surfaces: ['cli'],
};

const INERT_QUOTA_DIMENSION = {
  dimension: 'sap_concurrency',
  mode: 'strict_governed',
  limit: 100,
  surfaces: ['mcp_http'],
};

const updateSourceInvocation: WriteSafetyOperationInvocation = {
  surface: 'mcp',
  operation: 'update_source',
  objectType: 'PROG',
  objectName: 'ZFIXTURE_PROGRAM',
  packageName: 'ZFIXTURE_CORE',
  transportRequest: 'FIXK900001',
};

const createPackageInvocation: WriteSafetyOperationInvocation = {
  surface: 'mcp',
  operation: 'create_package',
  objectType: 'DEVC',
  objectName: 'ZFIXTURE_CORE',
  packageName: 'ZFIXTURE_CORE',
  transportRequest: 'FIXK900001',
};

function admissionInput(
  snapshot: ControlPlaneAuthorizationSnapshot,
  invocations: readonly WriteSafetyOperationInvocation[] = [
    updateSourceInvocation,
  ],
): ControlPlaneQuotaAdmissionInput {
  return {
    snapshot,
    runtimeSurface: 'mcp_http',
    invocationEvidence: { invocations },
  };
}

class ClockAdvancingAfterTransactionStore extends InMemoryControlPlaneQuotaStore {
  #advanceNextTransaction = false;

  constructor(private readonly advanceClock: () => void) {
    super();
  }

  advanceNextTransaction(): void {
    this.#advanceNextTransaction = true;
  }

  protected override async serialized<T>(operation: () => T): Promise<T> {
    return await super.serialized(() => {
      const result = operation();
      if (this.#advanceNextTransaction) {
        this.#advanceNextTransaction = false;
        this.advanceClock();
      }
      return result;
    });
  }
}

class ClockAdvancingTransactionStore extends InMemoryControlPlaneQuotaStore {
  #advanceNextTransaction = false;

  constructor(private readonly advanceClock: () => void) {
    super();
  }

  advanceNextTransaction(): void {
    this.#advanceNextTransaction = true;
  }

  protected override async serialized<T>(operation: () => T): Promise<T> {
    return await super.serialized(() => {
      if (this.#advanceNextTransaction) {
        this.#advanceNextTransaction = false;
        this.advanceClock();
      }
      return operation();
    });
  }
}

function createAccountant(input: {
  fixture: Fixture;
  clock: () => string;
  store?:
    | InMemoryControlPlaneQuotaStore
    | MockDistributedControlPlaneQuotaStore
    | ClockAdvancingTransactionStore;
  reservationIdFactory?: () => string;
}) {
  return new ControlPlaneQuotaAccountant({
    store: input.store ?? new InMemoryControlPlaneQuotaStore(),
    deployment: input.fixture.validationInput.deployment,
    clock: input.clock,
    runtimeInstanceId: 'runtime-test-instance',
    wiredSurfaces: ['mcp_http'],
    strictAccountingMaxStalenessSeconds: 0,
    defaultMutationReservationTtlSeconds: 5,
    ...(input.reservationIdFactory
      ? { reservationIdFactory: input.reservationIdFactory }
      : {}),
  });
}

describe('control-plane quota windowed accounting', () => {
  function strictInvocationBundle(
    fixture: Fixture,
    windowSeconds = 60,
    postMutate?: (unsigned: Record<string, unknown>) => void,
  ): Record<string, unknown> {
    return signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 100,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 100,
          windowSeconds,
          surfaces: ['mcp_http'],
        },
      ];
      postMutate?.(unsigned);
    });
  }

  it('rejects non-finite strict accounting staleness configuration', () => {
    const fixture = createControlPlaneTestFixture();
    const base = {
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: fixture.validationInput.deployment,
      clock: () => CONTROL_PLANE_FIXTURE_NOW,
      runtimeInstanceId: 'runtime-test-instance',
      wiredSurfaces: ['mcp_http' as const],
    };
    for (const strictAccountingMaxStalenessSeconds of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(
        () =>
          new ControlPlaneQuotaAccountant({
            ...base,
            strictAccountingMaxStalenessSeconds,
          }),
      ).toThrow('finite and non-negative');
    }
  });

  it('admits at the inclusive offline authority boundary', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      strictInvocationBundle(fixture, 60, (unsigned) => {
        unsigned.maxOfflineUseSeconds = 900;
      }),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });

    const result = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );

    expect(result).toMatchObject({ decision: 'allow' });
    expect(result.storeEvidence).toBeDefined();
  });

  it('keeps very large strict freshness bounds within the timestamp grammar', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      strictInvocationBundle(fixture),
    );
    const accountant = new ControlPlaneQuotaAccountant({
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: fixture.validationInput.deployment,
      clock: time.clock,
      runtimeInstanceId: 'runtime-test-instance',
      wiredSurfaces: ['mcp_http'],
      strictAccountingMaxStalenessSeconds: Number.MAX_VALUE,
    });

    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
  });

  it('counts each ordinary client retry as a separate dispatch admission', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 2,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });

    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
    const retry = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );
    expect(retry.decision).toBe('deny');
    expect(retry.reasonCode).toBe('CONTROL_PLANE_QUOTA_EXHAUSTED');
  });

  it('makes multi-constraint denial atomic without leaking the dimension that would pass', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 2,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 1,
          surfaces: ['mcp_http'],
        },
      ];
    });
    const time = mutableClock('2026-12-14T11:50:00Z');
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });

    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'deny' });

    time.addSeconds(1);
    // The server ceiling still has exactly one unit available from the first
    // admitted dispatch. If the denied second attempt had leaked into that
    // ceiling, this third admission would be denied.
    const third = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );
    expect(third).toMatchObject({ decision: 'allow' });
    expect(third.storeEvidence).toBeDefined();
  });

  it('does not reset allowance when only the bundle/policy generation rotates', async () => {
    const fixture = createControlPlaneTestFixture();
    const limited = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, limited);
    const accountant = createAccountant({ fixture, clock: time.clock });
    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });

    const rotated = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      unsigned.generation = 8;
      unsigned.issuedAt = '2026-12-14T11:50:00Z';
      unsigned.activationAt = '2026-12-14T11:55:00Z';
      (unsigned.policyGenerations as Record<string, number>).quotaPolicy = 5;
      payloads.quotaPolicy.profiles.push({
        profileId: 'rotated-inactive-metadata',
        dimensions: [
          {
            dimension: 'sap_concurrency',
            mode: 'disabled',
            surfaces: ['mcp_http'],
          },
        ],
      });
    });
    const rotatedSnapshot = createSnapshot(fixture, time.clock, rotated);
    await expect(
      accountant.admitInvocationDispatch(admissionInput(rotatedSnapshot)),
    ).resolves.toMatchObject({ decision: 'deny' });
  });

  it('keeps strict stale accounting atomic instead of committing before denial', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [INERT_QUOTA_DIMENSION];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const store = new MockDistributedControlPlaneQuotaStore();
    store.overrideEvidenceAt('2026-12-14T11:59:59Z');
    const accountant = createAccountant({ fixture, clock: time.clock, store });

    const stale = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );
    expect(stale).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
    });
    store.overrideEvidenceAt(undefined);
    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
  });

  it('honors bounded localAllocation and labels approximate aggregate exposure', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'bounded_local_approximation',
          limit: 10,
          localAllocation: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
    const denied = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );
    expect(denied.decision).toBe('deny');
    expect(
      denied.applicability.some(
        (entry) =>
          entry.enforcementEvidence === 'bounded_local_approximation' &&
          entry.aggregateExposure?.includes(
            'approximately N × local allocation',
          ),
      ),
    ).toBe(true);
  });

  it('reports disabled, inactive, inapplicable, and unsupported controls truthfully', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'sap_request_rate',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'disabled',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['cli'],
        },
        {
          dimension: 'control_plane_api_operation',
          mode: 'strict_governed',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['control_plane_api'],
        },
      ];
      payloads.quotaPolicy.profiles.push({
        profileId: 'inactive-quota',
        dimensions: [
          {
            dimension: 'invocation_dispatch',
            mode: 'strict_governed',
            limit: 10,
            windowSeconds: 60,
            surfaces: ['mcp_http'],
          },
        ],
      });
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    const decision = await accountant.admitInvocationDispatch(
      admissionInput(snapshot),
    );
    expect(decision.applicability).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reasonCode: 'CONTROL_PLANE_QUOTA_DIMENSION_UNSUPPORTED',
          status: 'unenforced',
        }),
        expect.objectContaining({
          reasonCode: 'CONTROL_PLANE_QUOTA_OPERATOR_DISABLED',
          status: 'unenforced',
        }),
        expect.objectContaining({
          reasonCode: 'CONTROL_PLANE_QUOTA_POLICY_INACTIVE',
          status: 'unenforced',
        }),
        expect.objectContaining({
          reasonCode: 'CONTROL_PLANE_QUOTA_SURFACE_NOT_APPLICABLE',
          status: 'not_applicable',
        }),
        expect.objectContaining({
          dimension: 'sap_request_rate',
          reasonCode: 'CONTROL_PLANE_QUOTA_ADMISSION_KIND_NOT_APPLICABLE',
          status: 'not_applicable',
        }),
      ]),
    );
  });

  it('enforces server-ceiling-only admission as one baseline unit without quota policy evidence', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [INERT_QUOTA_DIMENSION];
    });
    const time = mutableClock();
    const activated = createSnapshot(fixture, time.clock, bundle);
    const snapshot: ControlPlaneAuthorizationSnapshot = { ...activated };
    delete (snapshot as { quotaPolicy?: unknown }).quotaPolicy;
    const accountant = createAccountant({ fixture, clock: time.clock });
    const unknownAdmission = admissionInput(snapshot, [
      { surface: 'mcp', operation: 'not_in_inventory' },
    ]);

    await expect(
      accountant.admitInvocationDispatch(unknownAdmission),
    ).resolves.toMatchObject({ decision: 'allow' });
    await expect(
      accountant.admitInvocationDispatch(unknownAdmission),
    ).resolves.toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_EXHAUSTED',
    });
  });

  it('counts unweighted exact composite evidence as one baseline surface invocation unit', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.weightedCosts = [];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    const compositeAdmission = admissionInput(snapshot, [
      updateSourceInvocation,
      createPackageInvocation,
    ]);

    await expect(
      accountant.admitInvocationDispatch(compositeAdmission),
    ).resolves.toMatchObject({ decision: 'allow' });
    await expect(
      accountant.admitInvocationDispatch(compositeAdmission),
    ).resolves.toMatchObject({ decision: 'deny' });
  });

  it('fails closed only when configured weighted-cost applicability is indeterminate', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.weightedCosts = [
        {
          inventoryEntryId: 'sap.repository.object.write',
          dimension: 'invocation_dispatch',
          cost: 2,
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    const unknown = await accountant.admitInvocationDispatch(
      admissionInput(snapshot, [
        { surface: 'mcp', operation: 'not_in_inventory' },
      ]),
    );
    expect(unknown).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    });
    expect(
      unknown.applicability.find(
        (entry) =>
          entry.dimension === 'invocation_dispatch' &&
          entry.policyFamily === 'quotaPolicy' &&
          entry.surface === 'mcp_http',
      ),
    ).toMatchObject({
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    });
    await expect(
      accountant.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
    const compositeUnknown = await accountant.admitInvocationDispatch(
      admissionInput(snapshot, [
        updateSourceInvocation,
        { surface: 'mcp', operation: 'not_in_inventory' },
      ]),
    );
    expect(compositeUnknown.reasonCode).toBe(
      'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    );
  });

  it('fails closed before a weighted composite cost exceeds safe integer representation', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.weightedCosts = [
        {
          inventoryEntryId: 'sap.repository.object.write',
          dimension: 'invocation_dispatch',
          cost: Number.MAX_SAFE_INTEGER,
        },
        {
          inventoryEntryId: 'sap.repository.object.create',
          dimension: 'invocation_dispatch',
          cost: Number.MAX_SAFE_INTEGER,
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });

    await expect(
      accountant.admitInvocationDispatch(
        admissionInput(snapshot, [
          updateSourceInvocation,
          createPackageInvocation,
        ]),
      ),
    ).resolves.toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    });
  });

  it('does not merge deployment-scoped accounting keys across distinct deployments', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      const roles = (unsigned.payloads as Record<string, unknown>)
        .identityRoleScopes as {
        assignments: Record<string, unknown>[];
      };
      const secondAssignment = structuredClone(roles.assignments[0]);
      secondAssignment.assignmentId = 'assignment-2';
      secondAssignment.generation = 6;
      (secondAssignment.principal as Record<string, unknown>).subject =
        'subject-2';
      roles.assignments.push(secondAssignment);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'invocation_dispatch',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [INERT_QUOTA_DIMENSION];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const store = new InMemoryControlPlaneQuotaStore();
    const first = createAccountant({ fixture, clock: time.clock, store });
    const secondOptions = {
      ...fixture.validationInput.deployment,
      deploymentId: 'deployment-other',
    };
    const secondDeploymentAccountant = new ControlPlaneQuotaAccountant({
      store,
      deployment: secondOptions,
      clock: time.clock,
      runtimeInstanceId: 'runtime-test-instance',
      wiredSurfaces: ['mcp_http'],
      strictAccountingMaxStalenessSeconds: 0,
    });
    await expect(
      first.admitInvocationDispatch(admissionInput(snapshot)),
    ).resolves.toMatchObject({ decision: 'allow' });
    const otherPrincipalSnapshot = createSnapshot(
      fixture,
      time.clock,
      bundle,
      'subject-2',
    );
    // Deployment-scoped server ceilings are shared across principals in one
    // deployment rather than becoming accidental per-principal quota.
    await expect(
      first.admitInvocationDispatch(admissionInput(otherPrincipalSnapshot)),
    ).resolves.toMatchObject({ decision: 'deny' });
    await expect(
      secondDeploymentAccountant.admitInvocationDispatch(
        admissionInput(snapshot),
      ),
    ).resolves.toMatchObject({ decision: 'allow' });
  });

  it('does not split principal quota across credential assurance metadata', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      const roles = (unsigned.payloads as Record<string, unknown>)
        .identityRoleScopes as {
        assignments: { principal: Record<string, unknown> }[];
      };
      roles.assignments[0].principal = {
        ...roles.assignments[0].principal,
        credentialAssurance: 'password',
      };
    });
    const time = mutableClock();
    const snapshotForAssurance = (credentialAssurance: string) => {
      const runtime = createRuntime(fixture, time.clock, bundle);
      const base = fixturePrincipalEvidence();
      return runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: {
          ...base,
          principal: { ...base.principal, credentialAssurance },
        },
      });
    };
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });

    await expect(
      accountant.admitInvocationDispatch(
        admissionInput(snapshotForAssurance('password')),
      ),
    ).resolves.toMatchObject({ decision: 'allow' });
    await expect(
      accountant.admitInvocationDispatch(
        admissionInput(snapshotForAssurance('hardware-backed')),
      ),
    ).resolves.toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_EXHAUSTED',
    });
  });
});

describe('control-plane mutation reservation accounting', () => {
  function mutationBundle(
    fixture: Fixture,
    mutationLimit = 4,
    postMutate?: (unsigned: Record<string, unknown>) => void,
  ) {
    return signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'mutation_admission',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
        {
          dimension: 'sap_request_rate',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'mutation_dispatch',
          mode: 'strict_governed',
          limit: mutationLimit,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
        {
          dimension: 'sap_network_start',
          mode: 'strict_governed',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      postMutate?.(unsigned);
    });
  }

  it('refuses mutation reservation for exact read-only inventory evidence', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });
    const result = await accountant.reserveMutationDispatch(
      admissionInput(snapshot, [{ surface: 'mcp', operation: 'get_source' }]),
    );
    expect(result.decision).toBe('deny');
    expect(result.reservation).toBeUndefined();
    expect(result.quota.reasonCode).toBe(
      'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    );
  });

  it('allows mutation dispatch without a reservation when no mutation window applies', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundleWithoutMutationWindow = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [INERT_CEILING];
      payloads.quotaPolicy.profiles[0].dimensions = [INERT_QUOTA_DIMENSION];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      bundleWithoutMutationWindow,
    );
    const accountant = createAccountant({ fixture, clock: time.clock });

    const result = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );

    expect(result).toMatchObject({
      decision: 'allow',
      quota: { decision: 'allow', reasonCode: 'CONTROL_PLANE_QUOTA_ALLOWED' },
    });
    expect(result.reservation).toBeUndefined();
  });

  it('clamps very large reservation TTLs before calendar serialization', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });

    await expect(
      accountant.reserveMutationDispatch({
        ...admissionInput(snapshot),
        reservationTtlSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).resolves.toMatchObject({ decision: 'allow' });
  });

  it('clamps reservation expiry when every window horizon exceeds the timestamp grammar', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture, 4, (unsigned) => {
        const payloads = payloadsOf(unsigned);
        for (const ceiling of payloads.serverCeilings.profiles[0].ceilings) {
          if (ceiling.dimension === 'mutation_admission') {
            ceiling.windowSeconds = Number.MAX_SAFE_INTEGER;
          }
        }
        for (const dimension of payloads.quotaPolicy.profiles[0].dimensions) {
          if (dimension.dimension === 'mutation_dispatch') {
            dimension.windowSeconds = Number.MAX_SAFE_INTEGER;
          }
        }
      }),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });

    await expect(
      accountant.reserveMutationDispatch({
        ...admissionInput(snapshot),
        reservationTtlSeconds: Number.MAX_SAFE_INTEGER,
      }),
    ).resolves.toMatchObject({ decision: 'allow' });
  });

  it('uses runtime-generated reservation ids rather than caller-supplied identity', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    let next = 0;
    const accountant = createAccountant({
      fixture,
      clock: time.clock,
      reservationIdFactory: () => `runtime-reservation-${++next}`,
    });
    const input = {
      ...admissionInput(snapshot),
      reservationId: 'caller-controlled-id',
    };
    const first = await accountant.reserveMutationDispatch(input);
    expect(first).toMatchObject({ decision: 'allow' });
    expect(first.reservation?.reservationId).toBe('runtime-reservation-1');
  });

  it('voids an uncommitted reservation and commits only at SAP network-start evidence', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });

    const first = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(first.decision).toBe('allow');
    const reservationId = first.reservation?.reservationId;
    expect(reservationId).toBeDefined();
    await expect(
      accountant.voidMutationReservation(
        reservationId ?? '',
        'voided_after_cancellation',
      ),
    ).resolves.toBe(true);
    expect(store.reconciliationHistory()).toEqual([
      expect.objectContaining({ reason: 'voided_after_cancellation' }),
    ]);

    const second = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(second.decision).toBe('allow');
    const secondId = second.reservation?.reservationId ?? '';
    await expect(
      accountant.admitSapNetworkStart({
        ...admissionInput(snapshot),
        reservationId: secondId,
      }),
    ).resolves.toMatchObject({ decision: 'allow' });
    expect(store.reconciliationHistory()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reservationId: secondId,
          reason: 'committed_at_sap_network_start',
        }),
      ]),
    );
  });

  it('fails strict mutation accounting closed when the store is unavailable', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new MockDistributedControlPlaneQuotaStore();
    store.failNextTransactions(1);
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const result = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(result.decision).toBe('deny');
    expect(result.quota.reasonCode).toBe(
      'CONTROL_PLANE_QUOTA_ACCOUNTING_UNAVAILABLE',
    );
  });

  it('reconciles expired reservation capacity before a later atomic transaction', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock('2026-12-14T11:50:00Z');
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture, 2),
    );
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const first = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(first.decision).toBe('allow');

    time.addSeconds(5);
    // No explicit reconciliation call happens here. The next atomic
    // reservation transaction must first reconcile the abandoned reservation;
    // otherwise its reserved two units would still exhaust the limit-two bucket.
    const second = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(second.decision).toBe('allow');
    expect(store.reconciliationHistory()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'expired_unreconciled' }),
      ]),
    );
  });

  it('keeps strict mutation commit freshness atomic even without a separate SAP-start window', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'mutation_admission',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'mutation_dispatch',
          mode: 'strict_governed',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const store = new MockDistributedControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(reserved.decision).toBe('allow');
    store.overrideEvidenceAt('2026-12-14T11:59:59Z');
    const network = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot),
      reservationId: reserved.reservation?.reservationId ?? '',
    });
    expect(network).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
    });
    expect(store.reconciliationHistory()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'voided_after_denial' }),
      ]),
    );
  });

  it('keeps reserved strict freshness after assignment selection expires', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'mutation_admission',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'mutation_dispatch',
          mode: 'strict_governed',
          limit: 4,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      const roles = (unsigned.payloads as Record<string, unknown>)
        .identityRoleScopes as { assignments: { expiresAt: string }[] };
      roles.assignments[0].expiresAt = '2026-12-14T12:00:03Z';
    });
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const store = new MockDistributedControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch({
      ...admissionInput(snapshot),
      reservationTtlSeconds: 10,
    });
    expect(reserved.decision).toBe('allow');

    time.set('2026-12-14T12:00:04Z');
    store.overrideEvidenceAt('2026-12-14T11:59:59Z');
    const network = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot),
      reservationId: reserved.reservation?.reservationId ?? '',
    });
    expect(network).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
    });
  });

  it('uses transaction-time freshness when a reservation expires while commit is serialized', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new ClockAdvancingTransactionStore(() => {
      time.set('2026-12-14T12:00:06Z');
    });
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(reserved.decision).toBe('allow');

    store.advanceNextTransaction();
    const network = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot),
      reservationId: reserved.reservation?.reservationId ?? '',
    });
    expect(network).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_RESERVATION_INVALID',
    });
    expect(network.reason).toContain('not voided');
    expect(store.reconciliationHistory()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'expired_unreconciled' }),
      ]),
    );
  });

  it('marks SAP-start applicability unenforced when network-start cost is indeterminate', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const bundle = mutationBundle(fixture, 4, (unsigned) => {
      payloadsOf(unsigned).quotaPolicy.weightedCosts.push({
        inventoryEntryId: 'sap.repository.object.write',
        dimension: 'sap_network_start',
        cost: 2,
      });
    });
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(reserved.decision).toBe('allow');

    const network = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot, [
        { surface: 'mcp', operation: 'not_in_inventory' },
      ]),
      reservationId: reserved.reservation?.reservationId ?? '',
    });
    expect(network).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    });
    expect(
      network.applicability.find(
        (entry) =>
          entry.dimension === 'sap_network_start' &&
          entry.policyFamily === 'quotaPolicy' &&
          entry.surface === 'mcp_http',
      ),
    ).toMatchObject({
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
    });
  });

  it('enforces the deterministic authority deadline inside the serialized reservation transaction', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture, 4, (unsigned) => {
        unsigned.maxOfflineUseSeconds = 920;
      }),
    );
    const store = new ClockAdvancingTransactionStore(() => {
      time.set('2026-12-14T12:00:21Z');
    });
    const accountant = createAccountant({ fixture, clock: time.clock, store });

    store.advanceNextTransaction();
    const reserved = await accountant.reserveMutationDispatch({
      ...admissionInput(snapshot),
      reservationTtlSeconds: 30,
    });
    expect(reserved).toMatchObject({
      decision: 'deny',
      quota: { reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY' },
    });
    expect(reserved.quota.reason).toContain(
      'serialized reservation transaction',
    );
  });

  it('enforces the deterministic authority deadline inside the serialized commit transaction', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture, 4, (unsigned) => {
        unsigned.maxOfflineUseSeconds = 920;
      }),
    );
    const store = new ClockAdvancingTransactionStore(() => {
      time.set('2026-12-14T12:00:21Z');
    });
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch({
      ...admissionInput(snapshot),
      reservationTtlSeconds: 30,
    });
    expect(reserved.decision).toBe('allow');

    store.advanceNextTransaction();
    const network = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot),
      reservationId: reserved.reservation?.reservationId ?? '',
    });
    expect(network).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
    });
    expect(network.reason).toContain('serialized network-start transaction');
  });

  it('denies and voids at network start when bundle authority expired after reservation', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    const reservationId = reserved.reservation?.reservationId ?? '';
    time.set('2026-12-14T13:30:00Z');
    const result = await accountant.admitSapNetworkStart({
      ...admissionInput(snapshot),
      reservationId,
    });
    expect(result).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
    });
    expect(store.reconciliationHistory()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'expired_unreconciled' }),
      ]),
    );
    expect(store.reconciliationHistory()).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'voided_after_denial' }),
      ]),
    );
  });

  it('denies an unreserved SAP start when a second clock read crosses authority expiry', async () => {
    const fixture = createControlPlaneTestFixture();
    const snapshotTime = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      snapshotTime.clock,
      mutationBundle(fixture, 4, (unsigned) => {
        unsigned.maxOfflineUseSeconds = 900;
      }),
    );
    let networkClockReads = 0;
    const boundaryClock = () => {
      networkClockReads += 1;
      return networkClockReads === 1
        ? '2026-12-14T11:59:59.999Z'
        : '2026-12-14T12:00:00.001Z';
    };
    const accountant = createAccountant({
      fixture,
      clock: boundaryClock,
    });

    const result = await accountant.admitSapNetworkStart(
      admissionInput(snapshot),
    );

    expect(result).toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
    });
  });

  it('samples void and reconciliation clocks inside serialized transactions', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new ClockAdvancingTransactionStore(() => {
      time.set('2026-12-14T12:00:03Z');
    });
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    expect(reserved.decision).toBe('allow');

    store.advanceNextTransaction();
    await expect(
      accountant.voidMutationReservation(
        reserved.reservation?.reservationId ?? '',
        'voided_after_cancellation',
      ),
    ).resolves.toBe(true);
    expect(store.reconciliationHistory()).toEqual([
      expect.objectContaining({
        at: '2026-12-14T12:00:03.000Z',
        reason: 'voided_after_cancellation',
      }),
    ]);
  });

  it('expires unreconciled reservations with explicit reconciliation evidence', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const reserved = await accountant.reserveMutationDispatch(
      admissionInput(snapshot),
    );
    const reservationId = reserved.reservation?.reservationId ?? '';
    time.addSeconds(6);
    const events = await accountant.reconcileExpiredReservations();
    expect(events).toEqual([
      expect.objectContaining({
        reservationId,
        reason: 'expired_unreconciled',
      }),
    ]);
  });

  it('uses deterministic conservative summed inventory-backed cost for composite exact invocations', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      mutationBundle(fixture),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });
    const composite = await accountant.reserveMutationDispatch(
      admissionInput(snapshot, [
        updateSourceInvocation,
        createPackageInvocation,
      ]),
    );
    // update_source has the fixture weighted cost 2 and create_package has
    // the explicit strict-v1 unweighted inventory-backed cost 1: total 3.
    expect(composite.decision).toBe('allow');
    const second = await accountant.reserveMutationDispatch(
      admissionInput(snapshot, [
        updateSourceInvocation,
        createPackageInvocation,
      ]),
    );
    expect(second).toMatchObject({
      decision: 'deny',
      quota: {
        usageBefore: 3,
        cost: 3,
      },
    });
  });

  it('detects mutation relevance only from exact inventory/input evidence', () => {
    expect(
      controlPlaneInvocationsAreMutationRelevant([updateSourceInvocation]),
    ).toBe(true);
    expect(
      controlPlaneInvocationsAreMutationRelevant([
        { surface: 'mcp', operation: 'not_in_inventory' },
      ]),
    ).toBeUndefined();
    expect(
      controlPlaneInvocationsAreMutationRelevant([
        { surface: 'mcp', operation: 'not_in_inventory' },
        updateSourceInvocation,
      ]),
    ).toBe(true);
  });
});

describe('control-plane SAP network-start transport adapter', () => {
  function sapNetworkBundle(fixture: Fixture) {
    return signedMutation(fixture, (unsigned) => {
      const payloads = payloadsOf(unsigned);
      payloads.serverCeilings.profiles[0].ceilings = [
        {
          dimension: 'sap_request_rate',
          limit: 2,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.profiles[0].dimensions = [
        {
          dimension: 'sap_network_start',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
    });
  }

  it('consumes each mock transport retry separately and blocks a denied retry before network work', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = sapNetworkBundle(fixture);
    const time = mutableClock();
    const snapshot = createSnapshot(fixture, time.clock, bundle);
    const accountant = createAccountant({ fixture, clock: time.clock });
    const runner = new ControlPlaneSapNetworkStartAdmissionRunner(accountant);
    let networkStarts = 0;
    const mockTransport = async () => {
      networkStarts += 1;
      throw new Error('mock transient transport failure');
    };

    await expect(
      runner.run(admissionInput(snapshot), mockTransport),
    ).rejects.toThrow('mock transient transport failure');
    expect(networkStarts).toBe(1);
    await expect(
      runner.run(admissionInput(snapshot), mockTransport),
    ).rejects.toBeInstanceOf(ControlPlaneSapNetworkStartDeniedError);
    expect(networkStarts).toBe(1);
  });

  it('denies even an unreserved network start when bundle authority is stale', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      sapNetworkBundle(fixture),
    );
    const accountant = createAccountant({ fixture, clock: time.clock });
    time.set('2026-12-14T12:16:00Z');

    await expect(
      accountant.admitSapNetworkStart(admissionInput(snapshot)),
    ).resolves.toMatchObject({
      decision: 'deny',
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
    });
  });

  it('rechecks authority after awaited admission before invoking the network callback', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = createSnapshot(
      fixture,
      time.clock,
      sapNetworkBundle(fixture),
    );
    const store = new ClockAdvancingAfterTransactionStore(() => {
      time.set('2026-12-14T12:16:00Z');
    });
    const accountant = createAccountant({ fixture, clock: time.clock, store });
    const runner = new ControlPlaneSapNetworkStartAdmissionRunner(accountant);
    let networkStarts = 0;
    store.advanceNextTransaction();

    await expect(
      runner.run(admissionInput(snapshot), async () => {
        networkStarts += 1;
      }),
    ).rejects.toMatchObject({
      decision: {
        reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
      },
    });
    expect(networkStarts).toBe(0);
  });
});
