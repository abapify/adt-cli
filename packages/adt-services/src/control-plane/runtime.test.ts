import { describe, expect, it } from 'vitest';
import {
  controlPlaneAuthorizationSnapshotMatchesEvidence,
  controlPlaneDiscoveryFingerprint,
  CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES,
  ControlPlaneBundleRuntime,
  ControlPlaneDiscoveryProjectionCache,
  createControlPlaneDiscoveryProjection,
  digestControlPlaneJson,
  evaluateControlPlaneOperationAuthority,
  projectControlPlaneDiscoveryOperations,
  type ControlPlaneAuthorizationSnapshot,
  type ControlPlaneOperationEvaluationContext,
  type ControlPlaneTrustedPrincipalEvidence,
} from './index';
import {
  createControlPlaneTestFixture,
  CONTROL_PLANE_FIXTURE_NOW,
} from './fixtures';

const clone = <T>(value: T): T => structuredClone(value);

type Fixture = ReturnType<typeof createControlPlaneTestFixture>;

function mutableClock(initial = CONTROL_PLANE_FIXTURE_NOW) {
  let current = initial;
  return {
    clock: () => current,
    set(value: string) {
      current = value;
    },
  };
}

function createRuntime(fixture: Fixture, clock: () => string) {
  return new ControlPlaneBundleRuntime({
    deployment: fixture.validationInput.deployment,
    trustAnchors: fixture.validationInput.trustAnchors,
    implementationCeilingMaxima:
      fixture.validationInput.implementationCeilingMaxima,
    clock,
  });
}

function activateFixtureBundle(
  fixture: Fixture,
  runtime: ControlPlaneBundleRuntime,
  bundle: unknown = fixture.bundle,
) {
  return runtime.activateBundle(bundle, {
    lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
  });
}

function fixturePrincipalEvidence(
  overrides: Partial<ControlPlaneTrustedPrincipalEvidence['principal']> = {},
): ControlPlaneTrustedPrincipalEvidence {
  return {
    evidenceType: 'trusted-proxy',
    principal: {
      kind: 'person',
      issuer: 'https://issuer.example.test',
      subject: 'subject-1',
      tenant: 'tenant-fixture',
      ...overrides,
    },
    authenticatedAt: '2026-12-14T11:50:00Z',
  };
}

const updateSourceInvocation = {
  surface: 'mcp' as const,
  operation: 'update_source',
  objectType: 'PROG',
  objectName: 'ZFIXTURE_PROGRAM',
  packageName: 'ZFIXTURE_CORE',
  transportRequest: 'FIXK900001',
};

function evaluateUpdateSource(
  snapshot: ControlPlaneAuthorizationSnapshot,
  now: string,
  invocation: ControlPlaneOperationEvaluationContext['invocation'] = updateSourceInvocation,
) {
  return evaluateControlPlaneOperationAuthority({
    context: { invocation, destinationRef: 'fixture-destination' },
    localDecision: { decision: 'allow' },
    snapshot,
    now,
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

describe('control-plane runtime bundle activation', () => {
  it('does not expose mutable trusted principal evidence vocabulary', () => {
    expect(
      Object.isFrozen(CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES),
    ).toBe(true);
    expect(() =>
      (
        CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES as unknown as string[]
      ).push('invented-evidence'),
    ).toThrow(TypeError);
  });

  it('activates a valid bundle and never displaces it with an invalid replacement', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const first = activateFixtureBundle(fixture, runtime);
    expect(first.activated).toBe(true);
    expect(first.report.status).toBe('pass');
    expect(runtime.state().current?.generation).toBe(7);
    const digestBefore = runtime.state().current?.canonicalDigest;

    const wrongTarget = signedMutation(fixture, (unsigned) => {
      (unsigned.deploymentSelector as Record<string, unknown>).deploymentId =
        'other-deployment';
      unsigned.generation = 8;
    });
    const replacement = activateFixtureBundle(fixture, runtime, wrongTarget);
    expect(replacement.activated).toBe(false);
    expect(replacement.report.status).toBe('fail');
    expect(replacement.rejectionCode).toBe(
      'CP_BUNDLE_DEPLOYMENT_TARGET_MISMATCH',
    );
    expect(runtime.state().current?.generation).toBe(7);
    expect(runtime.state().current?.canonicalDigest).toBe(digestBefore);
  });

  it('rejects expired candidates without changing chain state', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    expect(activateFixtureBundle(fixture, runtime).activated).toBe(true);
    const before = runtime.state();

    const expired = signedMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.expiresAt = CONTROL_PLANE_FIXTURE_NOW;
    });
    const result = activateFixtureBundle(fixture, runtime, expired);
    expect(result.activated).toBe(false);
    expect(result.rejectionCode).toBe('CP_BUNDLE_EXPIRED');
    expect(runtime.state()).toEqual(before);
  });

  it('refreshes synchronization evidence by reactivating the same immutable generation', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    expect(activateFixtureBundle(fixture, runtime).activated).toBe(true);

    time.set('2026-12-14T12:10:00Z');
    const refreshed = runtime.activateBundle(fixture.bundle, {
      lastSuccessfulSyncAt: '2026-12-14T12:10:00Z',
    });
    expect(refreshed.activated).toBe(true);

    time.set('2026-12-14T12:35:00Z');
    expect(runtime.currentAuthority()).toBeDefined();
  });
});

describe('control-plane immutable authorization snapshots and authority', () => {
  it('binds trusted evidence and generations into an immutable snapshot', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const evidence = fixturePrincipalEvidence();
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: evidence,
    });

    expect(snapshot.principal.subject).toBe('subject-1');
    expect(snapshot.principalEvidencePresent).toBe(true);
    expect(snapshot.principalEvidenceDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(snapshot.bundleGeneration).toBe(7);
    expect(snapshot.policyGenerations?.identityRoleScopes).toBe(5);
    expect(
      snapshot.roleAssignments.map((assignment) => assignment.generation),
    ).toEqual([5]);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.roleAssignments[0]?.scope)).toBe(true);
    expect(
      controlPlaneAuthorizationSnapshotMatchesEvidence(snapshot, evidence),
    ).toBe(true);
    expect(
      controlPlaneAuthorizationSnapshotMatchesEvidence(
        snapshot,
        fixturePrincipalEvidence({ subject: 'other-subject' }),
      ),
    ).toBe(false);
  });

  it('rejects unsupported or malformed trusted evidence instead of granting role privilege', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);

    expect(() =>
      runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: {
          ...fixturePrincipalEvidence(),
          evidenceType: 'self-asserted-tool-argument',
        } as never,
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_RUNTIME_UNSUPPORTED_PRINCIPAL_EVIDENCE_TYPE',
      }),
    );
    expect(() =>
      runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: {
          ...fixturePrincipalEvidence(),
          mutableDisplayName: 'attacker-controlled',
        } as never,
      }),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_UNKNOWN_FIELD' }),
    );

    const accessorEvidence = { ...fixturePrincipalEvidence() };
    Object.defineProperty(accessorEvidence, 'credentialReference', {
      enumerable: true,
      get: () => 'attacker-controlled',
    });
    expect(() =>
      runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: accessorEvidence,
      }),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_ACCESSOR_PROPERTY' }),
    );
  });

  it('honors documented mutation-suppressing input when calculating invocation risk', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({});
    const evaluateCheckin = (input: Readonly<Record<string, unknown>>) =>
      evaluateControlPlaneOperationAuthority({
        context: {
          invocation: {
            surface: 'mcp',
            operation: 'sap_write',
            action: 'checkin_dry_run',
            input,
          },
        },
        localDecision: { decision: 'allow' },
        snapshot,
        now: CONTROL_PLANE_FIXTURE_NOW,
      });

    const dryRun = evaluateCheckin({ dryRun: true });
    expect(dryRun.decision).toBe('allow');
    expect(dryRun.reasonCode).toBe('CONTROL_PLANE_AUTHORITY_ALLOWED');

    const mutating = evaluateCheckin({ dryRun: false });
    expect(mutating.decision).toBe('deny');
    expect(mutating.reasonCode).toBe('CONTROL_PLANE_POSITIVE_ROLE_REQUIRED');
  });

  it('allows exact positive privileged scope evidence and fails closed for missing context', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });

    expect(
      evaluateUpdateSource(snapshot, CONTROL_PLANE_FIXTURE_NOW).decision,
    ).toBe('allow');
    const { transportRequest: _transportRequest, ...withoutTransport } =
      updateSourceInvocation;
    const missingTransport = evaluateUpdateSource(
      snapshot,
      CONTROL_PLANE_FIXTURE_NOW,
      withoutTransport,
    );
    expect(missingTransport.decision).toBe('deny');
    expect(missingTransport.reasonCode).toBe(
      'CONTROL_PLANE_SCOPE_CONTEXT_MISSING',
    );
  });

  it('never derives role privilege from tool-argument-like identity when trusted evidence is absent', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({});
    expect(snapshot.principal.kind).toBe('anonymous_credential_bucket');
    expect(snapshot.roleAssignments).toHaveLength(0);

    const result = evaluateUpdateSource(snapshot, CONTROL_PLANE_FIXTURE_NOW);
    expect(result.decision).toBe('deny');
    expect(result.reasonCode).toBe('CONTROL_PLANE_POSITIVE_ROLE_REQUIRED');
  });

  it('keeps local write-safety denial conjunctively denied even with positive role evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });
    const result = evaluateControlPlaneOperationAuthority({
      context: {
        invocation: updateSourceInvocation,
        destinationRef: 'fixture-destination',
      },
      localDecision: { decision: 'deny' },
      snapshot,
      now: CONTROL_PLANE_FIXTURE_NOW,
    });
    expect(result.decision).toBe('deny');
    expect(result.reasonCode).toBe('CONTROL_PLANE_LOCAL_POLICY_DENIED');
  });

  it('removes role privilege after assignment offline-window exhaustion', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });
    expect(
      evaluateUpdateSource(snapshot, CONTROL_PLANE_FIXTURE_NOW).decision,
    ).toBe('allow');

    const exhaustedAt = '2026-12-14T12:00:00.001Z';
    const result = evaluateUpdateSource(snapshot, exhaustedAt);
    expect(result.decision).toBe('deny');
    expect(result.reasonCode).toBe('CONTROL_PLANE_POSITIVE_ROLE_REQUIRED');
  });

  it('removes role privilege exactly at assignment expiry when offline windows remain fresh', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const longOfflineBundle = signedMutation(fixture, (unsigned) => {
      unsigned.maxOfflineUseSeconds = 7200;
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { maxOfflineUseSeconds: number }[];
      };
      roles.assignments[0].maxOfflineUseSeconds = 7200;
    });
    activateFixtureBundle(fixture, runtime, longOfflineBundle);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });

    expect(
      evaluateUpdateSource(snapshot, '2026-12-14T12:59:59.999Z').decision,
    ).toBe('allow');
    const expired = evaluateUpdateSource(snapshot, '2026-12-14T13:00:00Z');
    expect(expired.decision).toBe('deny');
    expect(expired.reasonCode).toBe('CONTROL_PLANE_POSITIVE_ROLE_REQUIRED');
  });

  it('treats assignment revocation as effective at its revocation generation', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const bundleWithRevocation = (revocationGeneration: number) =>
      signedMutation(fixture, (unsigned) => {
        const payloads = unsigned.payloads as Record<string, unknown>;
        const roles = payloads.identityRoleScopes as {
          assignments: { revocationGeneration?: number }[];
        };
        roles.assignments[0].revocationGeneration = revocationGeneration;
      });
    const snapshotFor = (revocationGeneration: number) => {
      const runtime = createRuntime(fixture, time.clock);
      activateFixtureBundle(
        fixture,
        runtime,
        bundleWithRevocation(revocationGeneration),
      );
      return runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: fixturePrincipalEvidence(),
      });
    };

    expect(
      evaluateUpdateSource(snapshotFor(6), CONTROL_PLANE_FIXTURE_NOW).decision,
    ).toBe('allow');
    const revoked = evaluateUpdateSource(
      snapshotFor(5),
      CONTROL_PLANE_FIXTURE_NOW,
    );
    expect(revoked.decision).toBe('deny');
    expect(revoked.reasonCode).toBe('CONTROL_PLANE_POSITIVE_ROLE_REQUIRED');
  });

  it('applies exact safe baseline after bundle offline expiry and denies unknown operations', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });
    const afterOfflineWindow = '2026-12-14T12:15:00.001Z';

    const read = evaluateControlPlaneOperationAuthority({
      context: {
        invocation: { surface: 'mcp', operation: 'get_source' },
      },
      localDecision: { decision: 'allow' },
      snapshot,
      now: afterOfflineWindow,
    });
    expect(read.decision).toBe('allow');
    expect(read.reasonCode).toBe('CONTROL_PLANE_SAFE_BASELINE_ALLOWED');

    const write = evaluateUpdateSource(snapshot, afterOfflineWindow);
    expect(write.decision).toBe('deny');
    expect(write.reasonCode).toBe('CONTROL_PLANE_SAFE_BASELINE_DENIED');

    const unknown = evaluateControlPlaneOperationAuthority({
      context: {
        invocation: { surface: 'mcp', operation: 'read_hypothetical_object' },
      },
      localDecision: { decision: 'allow' },
      snapshot,
      now: afterOfflineWindow,
    });
    expect(unknown.decision).toBe('deny');
    expect(unknown.reasonCode).toBe('CONTROL_PLANE_SAFE_BASELINE_DENIED');
  });

  it('applies a valid overlay only as a narrowing restriction and ignores that stale overlay after expiry', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const overlayBundle = signedMutation(fixture, (unsigned) => {
      unsigned.safeBaselineOverlay = { allowedOperations: [] };
    });
    const activation = activateFixtureBundle(fixture, runtime, overlayBundle);
    expect(activation.activated).toBe(true);
    const snapshot = runtime.createAuthorizationSnapshot({});
    const readInvocation = {
      surface: 'mcp' as const,
      operation: 'get_source',
      objectType: 'PROG',
      objectName: 'ZFIXTURE_PROGRAM',
    };
    const evaluateRead = (now: string) =>
      evaluateControlPlaneOperationAuthority({
        context: { invocation: readInvocation },
        localDecision: { decision: 'allow' },
        snapshot,
        now,
      });

    const narrowed = evaluateRead(CONTROL_PLANE_FIXTURE_NOW);
    expect(narrowed.decision).toBe('deny');
    expect(narrowed.reasonCode).toBe('CONTROL_PLANE_SAFE_BASELINE_DENIED');

    time.set('2026-12-14T13:30:00Z');
    const expiredFallback = evaluateRead('2026-12-14T13:30:00Z');
    expect(expiredFallback.decision).toBe('allow');
    expect(expiredFallback.reasonCode).toBe(
      'CONTROL_PLANE_SAFE_BASELINE_ALLOWED',
    );
  });
});

describe('control-plane deterministic discovery projection', () => {
  function projectionContext(withEvidence: boolean) {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const bundle = withEvidence
      ? signedMutation(fixture, (unsigned) => {
          const payloads = unsigned.payloads as Record<string, unknown>;
          const roles = payloads.identityRoleScopes as {
            assignments: { scope: Record<string, unknown> }[];
          };
          roles.assignments[0].scope = {
            allowOperations: [
              { surface: 'mcp', operation: 'update_source' },
              { surface: 'mcp', operation: 'get_source' },
            ],
          };
        })
      : fixture.bundle;
    activateFixtureBundle(fixture, runtime, bundle);
    const snapshot = runtime.createAuthorizationSnapshot(
      withEvidence
        ? { trustedPrincipalEvidence: fixturePrincipalEvidence() }
        : {},
    );
    const canonicalInputs = {
      runtimeSurface: 'mcp_http' as const,
      staticPolicyDigest: digestControlPlaneJson({ denyActions: [] }),
      destinationScopeState: {
        classes: ['read', 'write'],
        destinationKeys: [],
        scopedOperationClass: null,
        scopedToolNames: [],
        safeExecuteOperationId: null,
      },
      environmentClass: 'test' as const,
    };
    return { fixture, time, runtime, snapshot, canonicalInputs };
  }

  it('is deterministic, order-preserving, narrowing, and hides missing privileged scope evidence', () => {
    const { snapshot, canonicalInputs } = projectionContext(false);
    const operations = [
      { surface: 'mcp' as const, operation: 'get_source' },
      { surface: 'mcp' as const, operation: 'update_source' },
    ];
    const input = {
      snapshot,
      canonicalInputs,
      now: CONTROL_PLANE_FIXTURE_NOW,
    };
    const first = createControlPlaneDiscoveryProjection(input);
    const second = createControlPlaneDiscoveryProjection(input);
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(projectControlPlaneDiscoveryOperations(operations, first)).toEqual(
      projectControlPlaneDiscoveryOperations(operations, second),
    );
    expect(projectControlPlaneDiscoveryOperations(operations, first)).toEqual([
      operations[0],
    ]);
  });

  it('keeps a positively scoped privileged operation visible without broadening order', () => {
    const { snapshot, canonicalInputs } = projectionContext(true);
    const operations = [
      { surface: 'mcp' as const, operation: 'get_source' },
      { surface: 'mcp' as const, operation: 'update_source' },
    ];
    const projection = createControlPlaneDiscoveryProjection({
      snapshot,
      canonicalInputs,
      now: CONTROL_PLANE_FIXTURE_NOW,
    });
    expect(
      projectControlPlaneDiscoveryOperations(operations, projection),
    ).toEqual(operations);
  });

  it('uses trusted destination keys as existential discovery evidence without weakening direct invocation', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope = {
        allowOperations: [{ surface: 'mcp', operation: 'update_source' }],
        destinationRefs: ['fixture-destination'],
      };
    });
    activateFixtureBundle(fixture, runtime, bundle);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });
    const baseInputs = projectionContext(false).canonicalInputs;
    const operation = { surface: 'mcp' as const, operation: 'update_source' };
    const project = (destinationKeys: readonly string[]) =>
      createControlPlaneDiscoveryProjection({
        snapshot,
        canonicalInputs: {
          ...baseInputs,
          destinationScopeState: {
            ...baseInputs.destinationScopeState,
            destinationKeys,
          },
        },
        now: CONTROL_PLANE_FIXTURE_NOW,
      });

    expect(
      projectControlPlaneDiscoveryOperations([operation], project([])),
    ).toEqual([]);
    expect(
      projectControlPlaneDiscoveryOperations(
        [operation],
        project(['fixture-destination']),
      ),
    ).toEqual([operation]);

    const direct = evaluateControlPlaneOperationAuthority({
      context: { invocation: operation },
      localDecision: { decision: 'allow' },
      snapshot,
      now: CONTROL_PLANE_FIXTURE_NOW,
    });
    expect(direct.decision).toBe('deny');
    expect(direct.reasonCode).toBe('CONTROL_PLANE_SCOPE_CONTEXT_MISSING');
  });

  it('captures normalized destination state once for fingerprint and visibility', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const bundle = signedMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope = {
        allowOperations: [{ surface: 'mcp', operation: 'update_source' }],
        destinationRefs: ['fixture-destination'],
      };
    });
    activateFixtureBundle(fixture, runtime, bundle);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence(),
    });
    const { canonicalInputs } = projectionContext(true);
    const mutableDestinationKeys: string[] = [];
    const mutableCanonicalInputs = {
      ...canonicalInputs,
      destinationScopeState: {
        classes: ['read', 'write'],
        destinationKeys: mutableDestinationKeys,
        scopedOperationClass: null,
        scopedToolNames: [],
        safeExecuteOperationId: null,
      },
    };
    const operation = { surface: 'mcp' as const, operation: 'update_source' };
    const projection = createControlPlaneDiscoveryProjection({
      snapshot,
      canonicalInputs: mutableCanonicalInputs,
      now: CONTROL_PLANE_FIXTURE_NOW,
    });
    const fingerprint = projection.fingerprint;

    mutableDestinationKeys.push('fixture-destination');

    expect(projection.fingerprint).toBe(fingerprint);
    expect(projection.isVisible(operation)).toBe(false);
  });

  it('treats missing invocation-only local scope context as inconclusive for discovery', () => {
    const { snapshot, canonicalInputs } = projectionContext(true);
    const operation = { surface: 'mcp' as const, operation: 'update_source' };
    const projectWithReason = (reasonCode: string) =>
      createControlPlaneDiscoveryProjection({
        snapshot,
        canonicalInputs,
        now: CONTROL_PLANE_FIXTURE_NOW,
        localDecisionForOperation: () => ({
          decision: 'deny' as const,
          reasonCode,
        }),
      });

    expect(
      projectWithReason('WRITE_SAFETY_OBJECT_TYPE_REQUIRED').isVisible(
        operation,
      ),
    ).toBe(true);
    expect(
      projectWithReason('WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED').isVisible(
        operation,
      ),
    ).toBe(false);
  });

  it('applies pruning rules only on their declared runtime surfaces', () => {
    const context = projectionContext(false);
    const stdioOnlyBundle = signedMutation(context.fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      (payloads.pruningPolicy as Record<string, unknown>).surfaces = [
        'mcp_stdio',
      ];
    });
    const runtime = createRuntime(context.fixture, context.time.clock);
    activateFixtureBundle(context.fixture, runtime, stdioOnlyBundle);
    const snapshot = runtime.createAuthorizationSnapshot({});
    const operations = [
      { surface: 'mcp' as const, operation: 'get_source' },
      { surface: 'mcp' as const, operation: 'update_source' },
    ];

    const projection = createControlPlaneDiscoveryProjection({
      snapshot,
      canonicalInputs: context.canonicalInputs,
      now: CONTROL_PLANE_FIXTURE_NOW,
    });
    expect(
      projectControlPlaneDiscoveryOperations(operations, projection),
    ).toEqual(operations);
  });

  it('uses distinct canonical fingerprints for distinct principals at one generation', () => {
    const firstContext = projectionContext(true);
    const secondEvidence = fixturePrincipalEvidence({
      issuer: 'https://other-issuer.example.test',
    });
    const secondSnapshot = firstContext.runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: secondEvidence,
    });
    const firstFingerprint = controlPlaneDiscoveryFingerprint({
      snapshot: firstContext.snapshot,
      canonicalInputs: firstContext.canonicalInputs,
    });
    const secondFingerprint = controlPlaneDiscoveryFingerprint({
      snapshot: secondSnapshot,
      canonicalInputs: firstContext.canonicalInputs,
    });
    expect(firstFingerprint).not.toBe(secondFingerprint);
  });

  it('uses distinct effective-role fingerprints for distinct scopes at the same assignment generation', () => {
    const snapshotForScope = (operation: string) => {
      const fixture = createControlPlaneTestFixture();
      const time = mutableClock();
      const runtime = createRuntime(fixture, time.clock);
      const bundle = signedMutation(fixture, (unsigned) => {
        const payloads = unsigned.payloads as Record<string, unknown>;
        const roles = payloads.identityRoleScopes as {
          assignments: { scope: Record<string, unknown> }[];
        };
        roles.assignments[0].scope = {
          allowOperations: [{ surface: 'mcp', operation }],
        };
      });
      activateFixtureBundle(fixture, runtime, bundle);
      return runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: fixturePrincipalEvidence(),
      });
    };
    const firstSnapshot = snapshotForScope('get_source');
    const secondSnapshot = snapshotForScope('update_source');
    const { canonicalInputs } = projectionContext(true);

    expect(firstSnapshot.effectiveRoleFingerprint).not.toBe(
      secondSnapshot.effectiveRoleFingerprint,
    );
    expect(
      controlPlaneDiscoveryFingerprint({
        snapshot: firstSnapshot,
        canonicalInputs,
      }),
    ).not.toBe(
      controlPlaneDiscoveryFingerprint({
        snapshot: secondSnapshot,
        canonicalInputs,
      }),
    );
  });

  it('bounds the non-temporal projection cache and rejects invalid bounds', () => {
    expect(
      () => new ControlPlaneDiscoveryProjectionCache({ maxEntries: 0 }),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_RUNTIME_INVALID_PROJECTION_CACHE_BOUND',
      }),
    );

    const firstContext = projectionContext(true);
    const secondSnapshot = firstContext.runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: fixturePrincipalEvidence({
        issuer: 'https://other-issuer.example.test',
      }),
    });
    const cache = new ControlPlaneDiscoveryProjectionCache({ maxEntries: 1 });
    const firstFingerprint = controlPlaneDiscoveryFingerprint({
      snapshot: firstContext.snapshot,
      canonicalInputs: firstContext.canonicalInputs,
    });
    const secondFingerprint = controlPlaneDiscoveryFingerprint({
      snapshot: secondSnapshot,
      canonicalInputs: firstContext.canonicalInputs,
    });
    expect(
      cache.basis(firstContext.snapshot, firstContext.canonicalInputs)
        .fingerprint,
    ).toBe(firstFingerprint);
    expect(
      cache.basis(secondSnapshot, firstContext.canonicalInputs).fingerprint,
    ).toBe(secondFingerprint);
    expect(
      cache.basis(firstContext.snapshot, firstContext.canonicalInputs)
        .fingerprint,
    ).toBe(firstFingerprint);
  });

  it('does not reuse cached pruning rules across same-generation bundles with different content', () => {
    const snapshotForPrunedOperation = (prunedOperation: string) => {
      const fixture = createControlPlaneTestFixture();
      const time = mutableClock();
      const runtime = createRuntime(fixture, time.clock);
      const bundle = signedMutation(fixture, (unsigned) => {
        const payloads = unsigned.payloads as Record<string, unknown>;
        const roles = payloads.identityRoleScopes as {
          assignments: { scope: Record<string, unknown> }[];
        };
        roles.assignments[0].scope = {
          allowOperations: [
            { surface: 'mcp', operation: 'update_source' },
            { surface: 'mcp', operation: 'get_source' },
          ],
          denyOperations: [{ surface: 'mcp', operation: 'update_source' }],
          riskClasses: ['write'],
        };
        const pruning = payloads.pruningPolicy as {
          rules: { operations: unknown[]; visibility: string }[];
        };
        pruning.rules[0].operations = [
          { surface: 'mcp', operation: prunedOperation },
        ];
        pruning.rules[0].visibility = 'hide_when_role_denied';
      });
      activateFixtureBundle(fixture, runtime, bundle);
      return runtime.createAuthorizationSnapshot({
        trustedPrincipalEvidence: fixturePrincipalEvidence(),
      });
    };
    const { canonicalInputs } = projectionContext(true);
    const firstSnapshot = snapshotForPrunedOperation('update_source');
    const secondSnapshot = snapshotForPrunedOperation('get_source');
    const updateOperation = {
      surface: 'mcp' as const,
      operation: 'update_source',
    };

    expect(firstSnapshot.bundleDigest).not.toBe(secondSnapshot.bundleDigest);
    expect(
      controlPlaneDiscoveryFingerprint({
        snapshot: firstSnapshot,
        canonicalInputs,
      }),
    ).toBe(
      controlPlaneDiscoveryFingerprint({
        snapshot: secondSnapshot,
        canonicalInputs,
      }),
    );

    const cache = new ControlPlaneDiscoveryProjectionCache();
    const project = (snapshot: ControlPlaneAuthorizationSnapshot) =>
      createControlPlaneDiscoveryProjection({
        snapshot,
        canonicalInputs,
        now: CONTROL_PLANE_FIXTURE_NOW,
        cache,
      });
    expect(
      projectControlPlaneDiscoveryOperations(
        [updateOperation],
        project(firstSnapshot),
      ),
    ).toEqual([]);
    expect(
      projectControlPlaneDiscoveryOperations(
        [updateOperation],
        project(secondSnapshot),
      ),
    ).toEqual([updateOperation]);
  });

  it('rejects transient quota exhaustion as a pruning input', () => {
    const { snapshot, canonicalInputs } = projectionContext(true);
    expect(() =>
      controlPlaneDiscoveryFingerprint({
        snapshot,
        canonicalInputs: {
          ...canonicalInputs,
          destinationScopeState: { transientQuotaExhaustion: true } as never,
        },
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_RUNTIME_TRANSIENT_QUOTA_PRUNING_INPUT',
      }),
    );
    expect(() =>
      controlPlaneDiscoveryFingerprint({
        snapshot,
        canonicalInputs: {
          ...canonicalInputs,
          bundleDigest: 'invented-extra-input',
        } as never,
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_RUNTIME_INVALID_DISCOVERY_CANONICAL_INPUTS',
      }),
    );
  });

  it('rejects non-string static policy digests instead of coercing arrays', () => {
    const { snapshot, canonicalInputs } = projectionContext(true);
    expect(() =>
      controlPlaneDiscoveryFingerprint({
        snapshot,
        canonicalInputs: {
          ...canonicalInputs,
          staticPolicyDigest: ['a'.repeat(64)],
        } as never,
      }),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_RUNTIME_INVALID_DISCOVERY_CANONICAL_INPUTS',
      }),
    );
  });
});

describe('control-plane rollback rehearsal', () => {
  function generationMutation(fixture: Fixture, generation: number) {
    return signedMutation(fixture, (unsigned) => {
      unsigned.generation = generation;
      unsigned.bundleId = `fixture-bundle-g${generation}`;
    });
  }

  it('does not directly reactivate a superseded generation during rehearsal', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const generation8 = generationMutation(fixture, 8);
    expect(activateFixtureBundle(fixture, runtime, generation8).activated).toBe(
      true,
    );

    const rehearsal = runtime.rehearseRollback(fixture.bundle, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
    });
    expect(rehearsal.activated).toBe(false);
    expect(rehearsal.report.status).toBe('fail');
    expect(rehearsal.supersededGenerationReactivated).toBe(false);
    expect(rehearsal.mutatedRuntime).toBe(false);
    expect(runtime.state().current?.generation).toBe(8);
  });

  it('does not report resurrection for an ordinary bundle that has no rollback pins', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const ordinary = generationMutation(fixture, 8);
    const rehearsal = runtime.rehearseRollback(ordinary, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      rollbackValidation: {
        pins: {
          targetPayloadGenerations: { identityRoleScopes: 5 },
          targetPayloadDigests: {
            identityRoleScopes: digestControlPlaneJson(
              (fixture.unsignedBundle.payloads as Record<string, unknown>)
                .identityRoleScopes,
            ),
          },
        },
        lastKnownGoodBundleExpiresAt: '2026-12-14T11:00:00Z',
      },
    });

    expect(rehearsal.activated).toBe(true);
    expect(rehearsal.expiredLastKnownGoodResurrected).toBe(false);
  });

  it('rehearses rollback only through a newly issued higher-generation pinned bundle', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    expect(
      activateFixtureBundle(fixture, runtime, generationMutation(fixture, 8))
        .activated,
    ).toBe(true);

    const payloadDigest = digestControlPlaneJson(
      (fixture.unsignedBundle.payloads as Record<string, unknown>)
        .identityRoleScopes,
    );
    const rollbackPins = {
      targetPayloadGenerations: { identityRoleScopes: 5 },
      targetPayloadDigests: { identityRoleScopes: payloadDigest },
    };
    const rollback = signedMutation(fixture, (unsigned) => {
      unsigned.generation = 9;
      unsigned.bundleId = 'fixture-rollback-g9';
      unsigned.rollback = rollbackPins;
    });
    const rehearsal = runtime.rehearseRollback(rollback, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      rollbackValidation: {
        pins: rollbackPins,
        lastKnownGoodBundleExpiresAt: '2026-12-14T13:30:00Z',
      },
    });
    expect(rehearsal.activated).toBe(true);
    expect(rehearsal.evidenceClass).toBe('mock');
    expect(rehearsal.report.status).toBe('pass');
    expect(rehearsal.supersededGenerationReactivated).toBe(false);
    expect(runtime.state().current?.generation).toBe(8);
  });

  it('reports rejected rollback evidence instead of throwing while formatting the rehearsal result', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const payloadDigest = digestControlPlaneJson(
      (fixture.unsignedBundle.payloads as Record<string, unknown>)
        .identityRoleScopes,
    );
    const rollbackPins = {
      targetPayloadGenerations: { identityRoleScopes: 5 },
      targetPayloadDigests: { identityRoleScopes: payloadDigest },
    };
    const rollback = signedMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.rollback = rollbackPins;
    });

    const rehearsal = runtime.rehearseRollback(rollback, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      rollbackValidation: {
        pins: rollbackPins,
        lastKnownGoodBundleExpiresAt: 'not-a-timestamp',
      },
    });
    expect(rehearsal.activated).toBe(false);
    expect(rehearsal.report.status).toBe('fail');
    expect(rehearsal.expiredLastKnownGoodResurrected).toBe(false);
  });

  it('reports rollback expiry at the atomic activation validation time', () => {
    const fixture = createControlPlaneTestFixture();
    const baseMs = Date.parse('2026-12-14T12:00:00Z');
    const isoAt = (offsetSeconds: number) =>
      new Date(baseMs + offsetSeconds * 1000)
        .toISOString()
        .replace('.000Z', 'Z');
    let clockCalls = 0;
    const advancingClock = () => isoAt(clockCalls++);
    const runtime = new ControlPlaneBundleRuntime({
      deployment: fixture.validationInput.deployment,
      trustAnchors: fixture.validationInput.trustAnchors,
      implementationCeilingMaxima:
        fixture.validationInput.implementationCeilingMaxima,
      clock: advancingClock,
    });
    activateFixtureBundle(fixture, runtime);
    const payloadDigest = digestControlPlaneJson(
      (fixture.unsignedBundle.payloads as Record<string, unknown>)
        .identityRoleScopes,
    );
    const rollbackPins = {
      targetPayloadGenerations: { identityRoleScopes: 5 },
      targetPayloadDigests: { identityRoleScopes: payloadDigest },
    };
    const rollback = signedMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.rollback = rollbackPins;
    });

    clockCalls = 0;
    const rehearsal = runtime.rehearseRollback(rollback, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      rollbackValidation: {
        pins: rollbackPins,
        lastKnownGoodBundleExpiresAt: isoAt(2),
      },
    });
    expect(rehearsal.activated).toBe(true);
    expect(rehearsal.report.status).toBe('pass');
    expect(rehearsal.expiredLastKnownGoodResurrected).toBe(false);
  });

  it('rejects expired last-known-good rollback material instead of resurrecting privilege', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateFixtureBundle(fixture, runtime);
    const payloadDigest = digestControlPlaneJson(
      (fixture.unsignedBundle.payloads as Record<string, unknown>)
        .identityRoleScopes,
    );
    const rollbackPins = {
      targetPayloadGenerations: { identityRoleScopes: 5 },
      targetPayloadDigests: { identityRoleScopes: payloadDigest },
    };
    const rollback = signedMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.rollback = rollbackPins;
    });
    const rehearsal = runtime.rehearseRollback(rollback, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
      rollbackValidation: {
        pins: rollbackPins,
        lastKnownGoodBundleExpiresAt: '2026-12-14T11:00:00Z',
      },
    });
    expect(rehearsal.activated).toBe(false);
    expect(rehearsal.report.status).toBe('fail');
    expect(rehearsal.expiredLastKnownGoodResurrected).toBe(false);
  });
});
