import { describe, expect, it } from 'vitest';
import {
  canonicalizeControlPlaneJson,
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  controlPlaneOperationRequiresPositiveRoleEvidence,
  digestControlPlaneJson,
  validateControlPlaneBundle,
  validateControlPlaneTrustAnchor,
  validateIdentityRolesPayload,
  type ControlPlaneBundleValidationInput,
  type ControlPlaneRollbackPins,
} from './index';
import { createControlPlaneTestFixture } from './fixtures';
import { finalizeReport } from './validation-report';
import {
  ownFieldValue,
  parseIsoTimestamp,
  requireArrayField,
} from './validate-core';

const clone = <T>(value: T): T => structuredClone(value);

const signMutation = (
  fixture: ReturnType<typeof createControlPlaneTestFixture>,
  mutate: (unsigned: Record<string, unknown>) => void,
): Record<string, unknown> => {
  const unsigned = clone(fixture.unsignedBundle);
  mutate(unsigned);
  return fixture.signBundle(unsigned);
};

const failureCodes = (report: ReturnType<typeof validateControlPlaneBundle>) =>
  report.checks
    .filter((check) => check.status === 'fail')
    .map((check) => check.code);

describe('control-plane canonical JSON', () => {
  it('canonicalizes object keys deterministically while preserving array order', () => {
    expect(
      canonicalizeControlPlaneJson({ z: 1, a: [{ b: true, a: null }] }),
    ).toBe('{"a":[{"a":null,"b":true}],"z":1}');
  });

  it.each([
    ['undefined', { value: undefined }, 'CP_CANONICAL_UNDEFINED_VALUE'],
    ['function', { value: () => true }, 'CP_CANONICAL_UNSUPPORTED_TYPE'],
    ['symbol', { value: Symbol('x') }, 'CP_CANONICAL_UNSUPPORTED_TYPE'],
    ['bigint', { value: 1n }, 'CP_CANONICAL_UNSUPPORTED_TYPE'],
    [
      'non-finite number',
      { value: Number.NaN },
      'CP_CANONICAL_NON_FINITE_NUMBER',
    ],
    [
      'non-plain object',
      { value: new Date(0) },
      'CP_CANONICAL_NON_PLAIN_OBJECT',
    ],
  ])('rejects %s loudly', (_label, value, code) => {
    expect(() => canonicalizeControlPlaneJson(value)).toThrowError(
      expect.objectContaining({ code }),
    );
  });

  it('rejects sparse arrays as undefined contract data', () => {
    const value = new Array<unknown>(3);
    value[0] = 1;
    value[2] = 3;
    expect(() => canonicalizeControlPlaneJson(value)).toThrowError(
      expect.objectContaining({ code: 'CP_CANONICAL_UNDEFINED_VALUE' }),
    );
  });

  it('rejects accessor properties instead of reading changing input twice', () => {
    const value: Record<string, unknown> = {};
    let reads = 0;
    Object.defineProperty(value, 'mutating', {
      enumerable: true,
      get: () => {
        reads += 1;
        return reads === 1 ? 1 : Number.NaN;
      },
    });
    expect(() => canonicalizeControlPlaneJson(value)).toThrowError(
      expect.objectContaining({ code: 'CP_CANONICAL_ACCESSOR_PROPERTY' }),
    );
  });

  it('rejects array subclasses before input-controlled serialization methods', () => {
    class CustomArray extends Array<unknown> {}
    expect(() =>
      canonicalizeControlPlaneJson(CustomArray.from([1])),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CANONICAL_NON_PLAIN_ARRAY' }),
    );
  });

  it('rejects custom array properties before input-controlled methods', () => {
    const value = [1];
    Object.defineProperty(value, 'map', {
      value: () => [],
    });
    expect(() => canonicalizeControlPlaneJson({ value })).toThrowError(
      expect.objectContaining({
        code: 'CP_CANONICAL_ARRAY_CUSTOM_PROPERTY',
      }),
    );
  });

  it('rejects cyclic object graphs', () => {
    const value: Record<string, unknown> = {};
    value.self = value;
    expect(() => canonicalizeControlPlaneJson(value)).toThrowError(
      expect.objectContaining({ code: 'CP_CANONICAL_CYCLE' }),
    );
  });
});

describe('control-plane bundle validation', () => {
  it('passes the canonical fixture and produces deterministic reports', () => {
    const fixture = createControlPlaneTestFixture();
    const first = validateControlPlaneBundle(
      fixture.bundle,
      fixture.validationInput,
    );
    const second = validateControlPlaneBundle(
      fixture.bundle,
      fixture.validationInput,
    );
    expect(first.status).toBe('pass');
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.artifacts.map((artifact) => artifact.artifactType)).toEqual([
      'bundle',
      'serverCeilings',
      'identityRoleScopes',
      'quotaPolicy',
      'pruningPolicy',
      'auditExport',
      'validationPolicy',
    ]);
    expect(first.nonClaims.join(' ')).toContain('No live SAP');
  });

  it('requires every strict v1 payload family rather than silently missing controls', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      delete payloads.auditExport;
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_MISSING_PAYLOAD_FAMILY',
    );
  });

  it('rejects accessor properties in validation input before reading them', () => {
    const fixture = createControlPlaneTestFixture();
    const hostileInput = {
      ...fixture.validationInput,
    } as Record<string, unknown>;
    Object.defineProperty(hostileInput, 'trustAnchors', {
      enumerable: true,
      get: () => {
        throw undefined;
      },
    });
    const report = validateControlPlaneBundle(fixture.bundle, hostileInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_ACCESSOR_PROPERTY');
  });

  it('treats an explicitly reported undefined failure as failure', () => {
    const report = finalizeReport({ failure: undefined, hasFailure: true });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_VALIDATION_INTERNAL_ERROR');
  });

  it('does not copy unvalidated object key paths into failure reports', () => {
    const fixture = createControlPlaneTestFixture();
    const untrustedKey = 'untrusted-claim';
    const report = validateControlPlaneBundle(
      JSON.parse(`{"${untrustedKey}":1e400}`),
      fixture.validationInput,
    );
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CANONICAL_NON_FINITE_NUMBER');
    expect(JSON.stringify(report)).not.toContain(untrustedKey);
  });

  it('rejects impossible calendar dates instead of normalized instants', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      unsigned.activationAt = '2026-02-30T12:00:00Z';
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_INVALID_TIMESTAMP');
  });

  it('accepts valid leap dates, fractional seconds, and explicit offsets', () => {
    expect(
      Number.isFinite(
        parseIsoTimestamp('2024-02-29T23:59:58.123+01:30', 'test'),
      ),
    ).toBe(true);
    expect(() =>
      parseIsoTimestamp('2023-02-29T00:00:00Z', 'test'),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_INVALID_TIMESTAMP' }),
    );
  });

  it('rejects hollow quota and server-ceiling profile controls', () => {
    const fixture = createControlPlaneTestFixture();
    const emptyQuotaProfiles = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      (payloads.quotaPolicy as Record<string, unknown>).profiles = [];
    });
    expect(
      failureCodes(
        validateControlPlaneBundle(emptyQuotaProfiles, fixture.validationInput),
      ),
    ).toContain('CP_CONTRACT_EMPTY_ARRAY');

    const emptyCeilingDimensions = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const ceilings = payloads.serverCeilings as {
        profiles: Record<string, unknown>[];
      };
      ceilings.profiles[0].ceilings = [];
    });
    expect(
      failureCodes(
        validateControlPlaneBundle(
          emptyCeilingDimensions,
          fixture.validationInput,
        ),
      ),
    ).toContain('CP_CONTRACT_EMPTY_ARRAY');
  });

  it('rejects regex-like package constraints while preserving literal namespace forms', () => {
    const fixture = createControlPlaneTestFixture();
    const mutatePackagePatterns = (patterns: string[]) =>
      signMutation(fixture, (unsigned) => {
        const payloads = unsigned.payloads as Record<string, unknown>;
        const roles = payloads.identityRoleScopes as {
          assignments: { scope: Record<string, unknown> }[];
        };
        roles.assignments[0].scope.allowPackagePatterns = patterns;
      });
    expect(
      validateControlPlaneBundle(
        mutatePackagePatterns(['$TMP', '/FIXTURE/PACKAGE', 'ZFIXTURE*']),
        fixture.validationInput,
      ).status,
    ).toBe('pass');
    for (const pattern of ['Z[0-9]', 'ZFIX.*']) {
      const report = validateControlPlaneBundle(
        mutatePackagePatterns([pattern]),
        fixture.validationInput,
      );
      expect(report.status).toBe('fail');
      expect(failureCodes(report)).toContain(
        'CP_CONTRACT_INVALID_PACKAGE_PATTERN',
      );
    }
  });

  it('rejects non-MCP operations in MCP pruning rules', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const pruning = payloads.pruningPolicy as {
        rules: { operations: Record<string, unknown>[] }[];
      };
      pruning.rules[0].operations[0] = {
        surface: 'cli',
        operation: 'source get',
      };
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_INAPPLICABLE_PRUNING_OPERATION',
    );
  });

  it('matches private-key encodings without rejecting ordinary metadata text', () => {
    const fixture = createControlPlaneTestFixture();
    const metadataOnly = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { principal: Record<string, unknown> }[];
      };
      roles.assignments[0].principal.issuer = 'PRIVATE KEY INVENTORY';
    });
    expect(
      validateControlPlaneBundle(metadataOnly, fixture.validationInput).status,
    ).toBe('pass');

    const syntheticKeyType = 'PRIVATE KEY';
    const armoredFixtures = [
      [
        `-----BEGIN ${syntheticKeyType}-----`,
        'redacted',
        `-----END ${syntheticKeyType}-----`,
      ],
      [
        `---- BEGIN SSH2 ENCRYPTED ${syntheticKeyType} ----`,
        'redacted',
        `---- END SSH2 ENCRYPTED ${syntheticKeyType} ----`,
      ],
      [
        `metadata prefix -----BEGIN ${syntheticKeyType}----- metadata suffix`,
        'redacted',
        `-----END ${syntheticKeyType}-----`,
      ],
      [
        `metadata prefix ------BEGIN ${syntheticKeyType}----- metadata suffix`,
        'redacted',
        `-----END ${syntheticKeyType}-----`,
      ],
    ];
    for (const armoredLines of armoredFixtures) {
      const keyMaterial = signMutation(fixture, (unsigned) => {
        unsigned.issuer = armoredLines.join('\n');
      });
      const report = validateControlPlaneBundle(
        keyMaterial,
        fixture.validationInput,
      );
      expect(report.status).toBe('fail');
      expect(failureCodes(report)).toContain(
        'CP_CONTRACT_PROHIBITED_PRIVATE_KEY_MATERIAL',
      );
    }
  });

  it('rejects custom array properties in the shared payload validator', () => {
    const items = [1];
    Object.defineProperty(items, 'map', {
      value: () => [],
    });
    expect(() => requireArrayField({ items }, 'items', 'root')).toThrowError(
      expect.objectContaining({
        code: 'CP_CONTRACT_ARRAY_CUSTOM_PROPERTY',
      }),
    );
  });

  it('rejects signed arrays carrying method overrides that validators would consume', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    const payloads = mutated.payloads as Record<string, unknown>;
    const quota = payloads.quotaPolicy as {
      profiles: { dimensions: unknown[] }[];
    };
    Object.defineProperty(quota.profiles[0].dimensions, 'map', {
      value: () => [],
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CANONICAL_ARRAY_CUSTOM_PROPERTY',
    );
  });

  it('invalidates digest and signature trust when a covered payload mutates', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    const payloads = mutated.payloads as Record<string, unknown>;
    const roles = payloads.identityRoleScopes as {
      assignments: Record<string, unknown>[];
    };
    roles.assignments[0].roleId = 'mutated-role';
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_BUNDLE_DIGEST_MISMATCH');
  });

  it('rejects revocation generations before assignment generation', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: Record<string, unknown>[];
      };
      roles.assignments[0].generation = 5;
      roles.assignments[0].revocationGeneration = 4;
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_REVOCATION_BEFORE_ASSIGNMENT',
    );
  });

  it('rejects unknown major versions closed', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    mutated.schemaVersion = 'control-plane-bundle/v2';
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
    );
  });

  it('does not trust a key merely because the bundle names its key id', () => {
    const fixture = createControlPlaneTestFixture();
    const input = { ...fixture.validationInput, trustAnchors: [] };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_SIGNATURE_UNTRUSTED_KEY');
  });

  it('rejects wrong-length Ed25519 signature encodings before verification', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    const signature = mutated.signature as Record<string, unknown>;
    signature.value = Buffer.alloc(32).toString('base64');
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_SIGNATURE_INVALID_LENGTH');
  });

  it('rejects a valid-length but invalid signature', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    const signature = mutated.signature as Record<string, unknown>;
    signature.value = Buffer.alloc(64, 1).toString('base64');
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_SIGNATURE_VERIFICATION_FAILED');
  });

  it('rejects strict v1 additive unknown envelope fields', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    mutated.forwardCompatibleExtension = true;
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_UNKNOWN_FIELD');
  });

  it('rejects generation downgrade', () => {
    const fixture = createControlPlaneTestFixture();
    const input: ControlPlaneBundleValidationInput = {
      ...fixture.validationInput,
      highestObserved: {
        generation: 8,
        canonicalDigest: '0'.repeat(64),
      },
    };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_BUNDLE_GENERATION_DOWNGRADE');
  });

  it('rejects conflicting content for an immutable generation', () => {
    const fixture = createControlPlaneTestFixture();
    const input: ControlPlaneBundleValidationInput = {
      ...fixture.validationInput,
      highestObserved: {
        generation: 7,
        canonicalDigest: '0'.repeat(64),
      },
    };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_BUNDLE_GENERATION_CONFLICT');
  });

  it('fails closed when environment-class target evidence is missing', () => {
    const fixture = createControlPlaneTestFixture();
    const input: ControlPlaneBundleValidationInput = {
      ...fixture.validationInput,
      deployment: {
        deploymentId: 'deployment-fixture',
        deploymentClass: 'mcp_http',
      },
    };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_BUNDLE_DEPLOYMENT_TARGET_MISMATCH',
    );
  });

  it('rejects offline windows exceeding bundle validity', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      unsigned.maxOfflineUseSeconds = 7201;
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_BUNDLE_OFFLINE_WINDOW_EXCEEDS_VALIDITY',
    );
  });

  it('rejects expired bundles', () => {
    const fixture = createControlPlaneTestFixture();
    const input = { ...fixture.validationInput, now: '2026-12-14T13:30:00Z' };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_BUNDLE_EXPIRED');
  });
});

describe('control-plane payload contract validators', () => {
  it('rejects ambiguous operation refs when inventory requires exact action identity', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope.allowOperations = [
        { surface: 'mcp', operation: 'sap_write' },
      ];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_UNKNOWN_EXACT_OPERATION',
    );
  });

  it('preserves positive role evidence semantics by exact inventory risk', () => {
    expect(
      controlPlaneOperationRequiresPositiveRoleEvidence({
        surface: 'mcp',
        operation: 'update_source',
      }),
    ).toBe(true);
    expect(
      controlPlaneOperationRequiresPositiveRoleEvidence({
        surface: 'mcp',
        operation: 'get_source',
      }),
    ).toBe(false);
  });

  it('rejects non-exact package wildcard shapes', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope.allowPackagePatterns = ['Z*BAD'];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_INVALID_PACKAGE_PATTERN',
    );
  });

  it('rejects transient quota exhaustion as a pruning input', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const pruning = payloads.pruningPolicy as Record<string, unknown>;
      pruning.fingerprintInputs = ['transientQuotaExhaustion'];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_UNSUPPORTED_ENUM_VALUE',
    );
  });

  it('requires explicit integer weighted costs', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as {
        weightedCosts: Record<string, unknown>[];
      };
      quota.weightedCosts[0].cost = 1.5;
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
    );
  });

  it('rejects prohibited distributed secrets without echoing their values', () => {
    const fixture = createControlPlaneTestFixture();
    const sensitiveMarker = 'do-not-echo-this-marker';
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const audit = payloads.auditExport as Record<string, unknown>;
      audit.privateKey = sensitiveMarker;
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_PROHIBITED_DISTRIBUTED_FIELD',
    );
    expect(JSON.stringify(report)).not.toContain(sensitiveMarker);
    expect(JSON.stringify(report)).not.toContain('privateKey');
  });

  it('requires object and transport constraints in normalized exact form', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope.allowObjectTypes = ['prog'];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_NON_CANONICAL_IDENTIFIER',
    );
  });

  it('rejects unknown payload-family versions closed', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as Record<string, unknown>;
      quota.schemaVersion = 'control-plane-quota/v2';
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
    );
  });

  it('rejects ceilings above externally supplied implementation maxima', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      implementationCeilingMaxima: { invocation_dispatch: 99 },
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CEILING_EXCEEDS_IMPLEMENTATION_MAXIMUM',
    );
  });

  it('rejects inapplicable surface/dimension pairs', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const ceilings = payloads.serverCeilings as {
        profiles: { ceilings: Record<string, unknown>[] }[];
      };
      ceilings.profiles[0].ceilings[0].surfaces = ['control_plane_api'];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_INAPPLICABLE_SURFACE_DIMENSION',
    );
  });

  it('represents key-rotation continuity as unenforced input evidence only', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      rotationContinuity: [
        {
          evidenceType: 'operator-re-enrollment',
          fromKeyId: fixture.keyId,
          toKeyId: 'future-key',
          generation: 8,
        },
      ],
    });
    expect(report.status).toBe('pass');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_KEY_ROTATION_CONTINUITY_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('reports unsupported quota dimensions as unenforced and not green', () => {
    const fixture = createControlPlaneTestFixture();
    const input: ControlPlaneBundleValidationInput = {
      ...fixture.validationInput,
      unsupportedQuotaDimensions: ['sap_concurrency'],
    };
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('fail');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_QUOTA_DIMENSION_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
    expect(failureCodes(report)).toContain('CP_QUOTA_DIMENSION_UNENFORCED');
  });
});

describe('safe baseline and rollback chain validation', () => {
  it('allows exact read and transport-control session lifecycle operations only', () => {
    const fixture = createControlPlaneTestFixture();
    const validOverlay = signMutation(fixture, (unsigned) => {
      unsigned.safeBaselineOverlay = {
        allowedOperations: [
          { surface: 'mcp', operation: 'get_source' },
          { surface: 'mcp', operation: 'sap_connect' },
          { surface: 'mcp', operation: 'sap_disconnect' },
          { surface: 'mcp', operation: 'sap_admin', action: 'connect' },
        ],
      };
    });
    expect(
      validateControlPlaneBundle(validOverlay, fixture.validationInput).status,
    ).toBe('pass');

    const invalidOverlay = signMutation(fixture, (unsigned) => {
      unsigned.safeBaselineOverlay = {
        allowedOperations: [{ surface: 'mcp', operation: 'lock_object' }],
      };
    });
    const report = validateControlPlaneBundle(
      invalidOverlay,
      fixture.validationInput,
    );
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_SAFE_BASELINE_BROADENS_FLOOR',
    );
  });

  const rollbackFixture = () => {
    const fixture = createControlPlaneTestFixture();
    const payloads = fixture.unsignedBundle.payloads as Record<string, unknown>;
    const generations = Object.fromEntries(
      CONTROL_PLANE_PAYLOAD_FAMILIES.map((family) => [
        family,
        ownFieldValue(
          fixture.unsignedBundle.policyGenerations as Record<string, number>,
          family,
        ),
      ]),
    ) as ControlPlaneRollbackPins['targetPayloadGenerations'];
    const digests = Object.fromEntries(
      CONTROL_PLANE_PAYLOAD_FAMILIES.map((family) => [
        family,
        digestControlPlaneJson(ownFieldValue(payloads, family)),
      ]),
    ) as ControlPlaneRollbackPins['targetPayloadDigests'];
    const pins: ControlPlaneRollbackPins = {
      targetPayloadGenerations: generations,
      targetPayloadDigests: digests,
    };
    const unsigned = clone(fixture.unsignedBundle);
    unsigned.generation = 8;
    unsigned.rollback = pins;
    const bundle = fixture.signBundle(unsigned);
    const input: ControlPlaneBundleValidationInput = {
      ...fixture.validationInput,
      highestObserved: {
        generation: 7,
        canonicalDigest: digestControlPlaneJson(fixture.unsignedBundle),
      },
      rollbackValidation: {
        pins,
        lastKnownGoodBundleExpiresAt: '2026-12-14T13:30:00Z',
      },
    };
    return { fixture, bundle, input, pins };
  };

  it('accepts a newly issued higher-generation rollback matching external pins', () => {
    const { bundle, input } = rollbackFixture();
    const report = validateControlPlaneBundle(bundle, input);
    expect(report.status).toBe('pass');
  });

  it('rejects rollback payload pins that do not match external evidence', () => {
    const { bundle, input, pins } = rollbackFixture();
    const wrongPins: ControlPlaneRollbackPins = {
      targetPayloadGenerations: {
        ...pins.targetPayloadGenerations,
        serverCeilings: 2,
      },
      targetPayloadDigests: pins.targetPayloadDigests,
    };
    const report = validateControlPlaneBundle(bundle, {
      ...input,
      rollbackValidation: {
        pins: wrongPins,
        lastKnownGoodBundleExpiresAt: '2026-12-14T13:30:00Z',
      },
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_ROLLBACK_PIN_MISMATCH');
  });

  it('does not resurrect expired last-known-good material', () => {
    const { bundle, input, pins } = rollbackFixture();
    const report = validateControlPlaneBundle(bundle, {
      ...input,
      rollbackValidation: {
        pins,
        lastKnownGoodBundleExpiresAt: '2026-12-14T12:00:00Z',
      },
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_ROLLBACK_TARGET_EXPIRED');
  });

  it('requires external rollback pin evidence rather than trusting bundle metadata alone', () => {
    const { bundle, input } = rollbackFixture();
    const { rollbackValidation: _omitted, ...withoutPins } = input;
    const report = validateControlPlaneBundle(bundle, withoutPins);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_ROLLBACK_EXTERNAL_PINS_REQUIRED',
    );
  });

  it('rejects selectively ignored external rollback pin families', () => {
    const { bundle, input, pins } = rollbackFixture();
    const generations = { ...pins.targetPayloadGenerations };
    const digests = { ...pins.targetPayloadDigests };
    delete generations.validationPolicy;
    delete digests.validationPolicy;
    const report = validateControlPlaneBundle(bundle, {
      ...input,
      rollbackValidation: {
        pins: {
          targetPayloadGenerations: generations,
          targetPayloadDigests: digests,
        },
        lastKnownGoodBundleExpiresAt: '2026-12-14T13:30:00Z',
      },
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_ROLLBACK_PIN_SET_MISMATCH');
  });
});

describe('critical offline contract edge cases', () => {
  it('does not claim rollback pin validation for bundles without rollback metadata', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(
      fixture.bundle,
      fixture.validationInput,
    );
    expect(report.status).toBe('pass');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_ROLLBACK_PINS_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
    expect(
      report.checks.some((check) => check.code === 'CP_VALIDATE_ROLLBACK_PINS'),
    ).toBe(false);
  });

  it('marks generation-chain validation unenforced without chain evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(
      fixture.bundle,
      fixture.validationInput,
    );
    expect(report.status).toBe('pass');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_GENERATION_CHAIN_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('rejects inconsistent current and highest-observed chain evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const digest = digestControlPlaneJson(fixture.unsignedBundle);
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      current: { generation: 8, canonicalDigest: digest },
      highestObserved: { generation: 7, canonicalDigest: digest },
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_VALIDATION_INPUT_INCONSISTENT_CHAIN',
    );
  });

  it('reports unsupported ceiling dimensions as unenforced and not green', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      unsupportedCeilingDimensions: ['invocation_dispatch'],
    });
    expect(report.status).toBe('fail');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_CEILING_DIMENSION_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('reports ceiling surface applicability as unenforced for unsupported runtime surfaces', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      unsupportedRuntimeSurfaces: ['cli'],
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CEILING_DIMENSION_UNENFORCED');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_QUOTA_DIMENSION_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('does not greenwash implementation maxima for unsupported ceiling dimensions', () => {
    const fixture = createControlPlaneTestFixture();
    const { implementationCeilingMaxima: _omitted, ...input } =
      fixture.validationInput;
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...input,
      unsupportedCeilingDimensions: ['invocation_dispatch'],
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CEILING_DIMENSION_UNENFORCED');
    expect(failureCodes(report)).not.toContain(
      'CP_CEILING_IMPLEMENTATION_MAXIMA_MISSING',
    );
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_CEILING_MAXIMA_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('surfaces operator-disabled quota and audit controls as unenforced evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as {
        profiles: { dimensions: Record<string, unknown>[] }[];
      };
      quota.profiles[0].dimensions[0].mode = 'disabled';
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('pass');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_QUOTA_DIMENSION_OPERATOR_DISABLED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_AUDIT_EXPORT_OPERATOR_DISABLED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('rejects ambiguous overlapping dimensions across composed profiles', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as {
        profiles: Record<string, unknown>[];
      };
      quota.profiles.push({
        profileId: 'quota-overlap',
        dimensions: [
          {
            dimension: 'invocation_dispatch',
            mode: 'strict_governed',
            limit: 50,
            windowSeconds: 60,
            surfaces: ['cli'],
          },
        ],
      });
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope.quotaProfileRefs = [
        'quota-default',
        'quota-overlap',
      ];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_AMBIGUOUS_PROFILE_PRECEDENCE',
    );
  });

  it('rejects overlapping pruning rules for the same exact operation', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const pruning = payloads.pruningPolicy as {
        rules: Record<string, unknown>[];
      };
      pruning.rules.push({
        ruleId: 'contradictory-write-visibility',
        operations: [{ surface: 'mcp', operation: 'update_source' }],
        visibility: 'show_when_statically_served',
      });
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_DUPLICATE_VALUE');
  });

  it('rejects pruning policies with no applicable MCP surface', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const pruning = payloads.pruningPolicy as Record<string, unknown>;
      pruning.surfaces = [];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_EMPTY_SURFACE_APPLICABILITY',
    );
  });

  it('accepts the complete audit minimization set independent of authoring order', () => {
    const fixture = createControlPlaneTestFixture();
    const reordered = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const audit = payloads.auditExport as Record<string, unknown>;
      audit.prohibitedFields = [
        ...(audit.prohibitedFields as string[]),
      ].reverse();
    });
    const report = validateControlPlaneBundle(
      reordered,
      fixture.validationInput,
    );
    expect(report.status).toBe('pass');
  });

  it('rejects incomplete audit minimization and enabled empty export families', () => {
    const fixture = createControlPlaneTestFixture();
    const minimized = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const audit = payloads.auditExport as Record<string, unknown>;
      audit.prohibitedFields = ['credentials'];
    });
    expect(
      failureCodes(
        validateControlPlaneBundle(minimized, fixture.validationInput),
      ),
    ).toContain('CP_CONTRACT_AUDIT_MINIMIZATION_INCOMPLETE');

    const emptyFamilies = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const audit = payloads.auditExport as Record<string, unknown>;
      audit.exportMode = 'local_spool';
      audit.payloadFamilies = [];
    });
    expect(
      failureCodes(
        validateControlPlaneBundle(emptyFamilies, fixture.validationInput),
      ),
    ).toContain('CP_CONTRACT_EMPTY_AUDIT_PAYLOAD_FAMILIES');
  });

  it('rejects duplicate weighted-cost rows for one inventory entry and dimension', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as {
        weightedCosts: Record<string, unknown>[];
      };
      quota.weightedCosts.push({ ...quota.weightedCosts[0] });
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_DUPLICATE_VALUE');
  });

  it('rejects non-array rotation continuity as structured validation input', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      rotationContinuity: {} as never,
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_VALIDATION_INPUT_MALFORMED_ROTATION_EVIDENCE',
    );
  });

  it('strictly validates rotation continuity digest and generation evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const baseEvidence = {
      evidenceType: 'trusted-key-signature' as const,
      fromKeyId: 'old-key',
      toKeyId: 'new-key',
    };
    const invalidDigest = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      rotationContinuity: [{ ...baseEvidence, evidenceDigest: 'not-a-digest' }],
    });
    expect(invalidDigest.status).toBe('fail');
    expect(failureCodes(invalidDigest)).toContain('CP_CONTRACT_INVALID_DIGEST');

    const invalidGeneration = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      rotationContinuity: [{ ...baseEvidence, generation: 0 }],
    });
    expect(invalidGeneration.status).toBe('fail');
    expect(failureCodes(invalidGeneration)).toContain(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
    );
  });

  it('rejects composite inventory operations that remain ambiguous', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const roles = payloads.identityRoleScopes as {
        assignments: { scope: Record<string, unknown> }[];
      };
      roles.assignments[0].scope.allowOperations = [
        {
          surface: 'mcp',
          operation: 'sap_write',
          action: 'create_object_with_source',
        },
      ];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_AMBIGUOUS_EXACT_OPERATION',
    );
  });

  it('rejects mutation-dispatch weighted costs on read inventory entries', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const quota = payloads.quotaPolicy as {
        weightedCosts: Record<string, unknown>[];
      };
      quota.weightedCosts[0].inventoryEntryId = 'control.read.source';
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_MUTATION_COST_ON_READ_OPERATION',
    );
  });

  it('rejects rollback metadata without at least one payload pin', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      unsigned.rollback = {
        targetPayloadGenerations: {},
        targetPayloadDigests: {},
      };
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_ROLLBACK_PIN_REQUIRED');
  });

  it('does not echo unvalidated bundle identity into failure reports', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    const untrustedBundleId = 'unvalidated-sensitive-bundle-id';
    mutated.bundleId = untrustedBundleId;
    mutated.schemaVersion = 'control-plane-bundle/v2';
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(JSON.stringify(report)).not.toContain(untrustedBundleId);
  });

  it('does not echo environment fingerprints from invalid validation input', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      trustAnchors: 'malformed',
    });
    expect(report.status).toBe('fail');
    expect(report.environmentFingerprint).toBeUndefined();
    expect(JSON.stringify(report)).not.toContain('fixture-offline-validation');
  });

  it('keeps caller environment fingerprints when validation input itself is valid', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = clone(fixture.bundle) as Record<string, unknown>;
    mutated.schemaVersion = 'control-plane-bundle/v2';
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(report.environmentFingerprint).toBe('fixture-offline-validation');
  });

  it('rejects validation policies with no required gates or evidence classes', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const validationPolicy = payloads.validationPolicy as Record<
        string,
        unknown
      >;
      validationPolicy.requiredGates = [];
      validationPolicy.allowedEvidenceClasses = [];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_CONTRACT_EMPTY_VALIDATION_POLICY_SET',
    );

    const noEvidence = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const validationPolicy = payloads.validationPolicy as Record<
        string,
        unknown
      >;
      validationPolicy.allowedEvidenceClasses = [];
    });
    expect(
      failureCodes(
        validateControlPlaneBundle(noEvidence, fixture.validationInput),
      ),
    ).toContain('CP_CONTRACT_EMPTY_VALIDATION_POLICY_SET');
  });

  it('rejects bundle-controlled non-claims instead of echoing arbitrary claims', () => {
    const fixture = createControlPlaneTestFixture();
    const injectedClaim = 'Live SAP validation is claimed.';
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const validationPolicy = payloads.validationPolicy as Record<
        string,
        unknown
      >;
      validationPolicy.nonClaims = [injectedClaim];
    });
    const report = validateControlPlaneBundle(mutated, fixture.validationInput);
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CONTRACT_UNKNOWN_FIELD');
    expect(JSON.stringify(report)).not.toContain(injectedClaim);
    expect(report.nonClaims).toContain(
      'No live SAP system validation is claimed.',
    );
  });

  it('rejects exhausted offline windows from synchronization evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      lastSuccessfulSyncAt: '2026-12-14T10:00:00Z',
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_BUNDLE_OFFLINE_WINDOW_EXHAUSTED',
    );
  });

  it('marks offline-window validation unenforced without synchronization evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const { lastSuccessfulSyncAt: _omitted, ...input } =
      fixture.validationInput;
    const report = validateControlPlaneBundle(fixture.bundle, input);
    expect(report.status).toBe('pass');
    expect(
      report.checks.some(
        (check) =>
          check.code === 'CP_OFFLINE_WINDOW_UNENFORCED' &&
          check.status === 'unenforced',
      ),
    ).toBe(true);
  });

  it('rejects malformed trust anchors even before bundle signature selection', () => {
    const fixture = createControlPlaneTestFixture();
    const anchor = fixture.validationInput.trustAnchors[0];
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      trustAnchors: [
        {
          ...anchor,
          publicKeySpkiBase64: Buffer.alloc(10).toString('base64'),
        },
      ],
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_SIGNATURE_MALFORMED_TRUST_ANCHOR',
    );
  });

  it('rejects trailing bytes after a trust-anchor SPKI value', () => {
    const fixture = createControlPlaneTestFixture();
    const anchor = fixture.validationInput.trustAnchors[0];
    const padded = Buffer.concat([
      Buffer.from(anchor.publicKeySpkiBase64, 'base64'),
      Buffer.from([0]),
    ]).toString('base64');
    const report = validateControlPlaneBundle(fixture.bundle, {
      ...fixture.validationInput,
      trustAnchors: [{ ...anchor, publicKeySpkiBase64: padded }],
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain(
      'CP_SIGNATURE_MALFORMED_TRUST_ANCHOR',
    );
  });

  it('validates malformed one-sided trust-anchor validity bounds', () => {
    const fixture = createControlPlaneTestFixture();
    const anchor = fixture.validationInput.trustAnchors[0];
    expect(() => {
      validateControlPlaneTrustAnchor({
        ...anchor,
        validFrom: undefined,
        validUntil: 'not-a-timestamp',
      });
    }).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_INVALID_TIMESTAMP' }),
    );
    expect(() => {
      validateControlPlaneTrustAnchor({
        ...anchor,
        validFrom: '2026-12-14T11:00:00Z',
        validUntil: undefined,
      });
    }).not.toThrow();
  });

  it('rejects sparse arrays in standalone payload validators', () => {
    const fixture = createControlPlaneTestFixture();
    const payloads = fixture.unsignedBundle.payloads as Record<string, unknown>;
    const identity = clone(payloads.identityRoleScopes) as Record<
      string,
      unknown
    >;
    identity.assignments = new Array(1);
    expect(() => validateIdentityRolesPayload(identity)).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_SPARSE_ARRAY' }),
    );
  });

  it('rejects accessor-backed optional principal fields in standalone validators', () => {
    const fixture = createControlPlaneTestFixture();
    const payloads = fixture.unsignedBundle.payloads as Record<string, unknown>;
    const identity = clone(payloads.identityRoleScopes) as {
      assignments: { principal: Record<string, unknown> }[];
    };
    Object.defineProperty(identity.assignments[0].principal, 'proxyNamespace', {
      enumerable: true,
      get: () => 'first-namespace',
    });
    expect(() => validateIdentityRolesPayload(identity)).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_ACCESSOR_PROPERTY' }),
    );
  });

  it('reports unsupported ceiling surfaces before requiring implementation maxima', () => {
    const fixture = createControlPlaneTestFixture();
    const mutated = signMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const ceilings = payloads.serverCeilings as {
        profiles: { ceilings: Record<string, unknown>[] }[];
      };
      ceilings.profiles[0].ceilings[0].surfaces = ['cli'];
    });
    const { implementationCeilingMaxima: _omitted, ...input } =
      fixture.validationInput;
    const report = validateControlPlaneBundle(mutated, {
      ...input,
      unsupportedRuntimeSurfaces: ['cli'],
    });
    expect(report.status).toBe('fail');
    expect(failureCodes(report)).toContain('CP_CEILING_DIMENSION_UNENFORCED');
    expect(failureCodes(report)).not.toContain(
      'CP_CEILING_IMPLEMENTATION_MAXIMA_MISSING',
    );
  });
});
