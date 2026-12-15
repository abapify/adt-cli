import { generateKeyPairSync, sign } from 'node:crypto';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import {
  CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION,
  CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
  CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION,
  CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS,
  CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
  CONTROL_PLANE_QUOTA_SCHEMA_VERSION,
  CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION,
  CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION,
  type ControlPlaneBundleValidationInput,
} from './types';

export interface ControlPlaneTestFixture {
  readonly bundle: unknown;
  readonly unsignedBundle: Record<string, unknown>;
  readonly validationInput: ControlPlaneBundleValidationInput;
  readonly signBundle: (
    unsignedBundle: Record<string, unknown>,
  ) => Record<string, unknown>;
  readonly publicKeySpkiBase64: string;
  readonly keyId: string;
}

const FIXED_NOW = '2026-12-14T12:00:00Z';

function fixtureServerCeilingsPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION,
    profiles: [
      {
        profileId: 'ceiling-default',
        ceilings: [
          {
            dimension: 'invocation_dispatch',
            limit: 100,
            windowSeconds: 60,
            surfaces: ['cli', 'mcp_stdio', 'mcp_http'],
          },
        ],
      },
    ],
  };
}

function fixtureRoleScope(): Record<string, unknown> {
  return {
    allowOperations: [
      { surface: 'mcp', operation: 'update_source' },
      { surface: 'mcp', operation: 'get_source' },
    ],
    denyOperations: [
      { surface: 'mcp', operation: 'sap_write', action: 'delete_object' },
    ],
    allowObjectTypes: ['PROG', 'CLAS'],
    allowPackagePatterns: ['ZFIXTURE*'],
    allowTransports: ['FIXK900001'],
    riskClasses: ['write'],
    destinationRefs: ['fixture-destination'],
    deploymentClasses: ['mcp_http'],
    environmentClasses: ['test'],
    quotaProfileRefs: ['quota-default'],
    serverCeilingProfileRefs: ['ceiling-default'],
  };
}

function fixtureIdentityRolesPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION,
    assignments: [
      {
        assignmentId: 'assignment-1',
        generation: 5,
        principal: {
          kind: 'person',
          issuer: 'https://issuer.example.test',
          subject: 'subject-1',
          tenant: 'tenant-fixture',
        },
        roleId: 'developer',
        scope: fixtureRoleScope(),
        notBefore: '2026-12-14T11:00:00Z',
        expiresAt: '2026-12-14T13:00:00Z',
        maxOfflineUseSeconds: 900,
        provenance: {
          source: 'fixture-control-plane',
          sourceGeneration: 11,
          mappingGeneration: 12,
        },
      },
    ],
  };
}

function fixtureQuotaPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_QUOTA_SCHEMA_VERSION,
    profiles: [
      {
        profileId: 'quota-default',
        dimensions: [
          {
            dimension: 'invocation_dispatch',
            mode: 'strict_governed',
            limit: 100,
            windowSeconds: 60,
            surfaces: ['cli', 'mcp_stdio', 'mcp_http'],
          },
          {
            dimension: 'sap_concurrency',
            mode: 'strict_governed',
            limit: 4,
            surfaces: ['mcp_http'],
          },
        ],
      },
    ],
    weightedCosts: [
      {
        inventoryEntryId: 'sap.repository.object.write',
        dimension: 'mutation_dispatch',
        cost: 2,
      },
    ],
  };
}

function fixturePruningPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
    fingerprintInputs: [...CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS],
    identityBinding: 'effective-role-fingerprint',
    surfaces: ['mcp_stdio', 'mcp_http'],
    rules: [
      {
        ruleId: 'hide-write-without-scope',
        operations: [{ surface: 'mcp', operation: 'update_source' }],
        visibility: 'hide_when_scope_evidence_missing',
      },
    ],
  };
}

function fixtureAuditExportPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION,
    envelopeLineage: 'centralized-audit-envelope/v1',
    payloadFamilies: ['bundle-lifecycle', 'role-assignment'],
    exportMode: 'disabled',
    sequenceGapMode: 'marker_required',
    prohibitedFields: [
      'credentials',
      'signingPrivateKeys',
      'sourceCode',
      'arbitraryToolInput',
      'sapPasswords',
      'bearerTokens',
      'rawUrls',
      'unverifiedPrincipalClaims',
    ],
  };
}

function fixtureValidationPolicyPayload(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION,
    requiredGates: ['preflight', 'rollback'],
    allowedEvidenceClasses: ['static', 'unit', 'mock'],
  };
}

function fixturePayloads(): Record<string, unknown> {
  return {
    serverCeilings: fixtureServerCeilingsPayload(),
    identityRoleScopes: fixtureIdentityRolesPayload(),
    quotaPolicy: fixtureQuotaPayload(),
    pruningPolicy: fixturePruningPayload(),
    auditExport: fixtureAuditExportPayload(),
    validationPolicy: fixtureValidationPolicyPayload(),
  };
}

function canonicalUnsignedBundle(): Record<string, unknown> {
  return {
    schemaVersion: CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
    bundleId: 'fixture-bundle',
    issuer: 'fixture-operator',
    generation: 7,
    issuedAt: '2026-12-14T11:00:00Z',
    activationAt: '2026-12-14T11:30:00Z',
    expiresAt: '2026-12-14T13:30:00Z',
    maxOfflineUseSeconds: 1800,
    deploymentSelector: {
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClasses: ['test'],
    },
    policyGenerations: {
      serverCeilings: 3,
      identityRoleScopes: 5,
      quotaPolicy: 4,
      pruningPolicy: 2,
      auditExport: 1,
      validationPolicy: 1,
    },
    payloads: fixturePayloads(),
  };
}

function createValidationInput(
  keyId: string,
  publicKeySpkiBase64: string,
): ControlPlaneBundleValidationInput {
  return {
    now: FIXED_NOW,
    trustAnchors: [
      {
        keyId,
        publicKeySpkiBase64,
        validFrom: '2026-12-14T00:00:00Z',
        validUntil: '2026-12-15T00:00:00Z',
      },
    ],
    deployment: {
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
    },
    implementationCeilingMaxima: {
      invocation_dispatch: 100,
    },
    lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
    environmentFingerprint: 'fixture-offline-validation',
  };
}

/** Create self-contained contract fixtures with Ed25519 keys generated only in memory. */
export function createControlPlaneTestFixture(): ControlPlaneTestFixture {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeySpkiBase64 = publicKey
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  const keyId = 'fixture-ed25519-key';

  const signBundle = (
    unsignedBundle: Record<string, unknown>,
  ): Record<string, unknown> => {
    const canonicalBytes = canonicalizeControlPlaneJson(unsignedBundle);
    const signatureValue = sign(
      null,
      Buffer.from(canonicalBytes, 'utf8'),
      privateKey,
    ).toString('base64');
    return {
      ...unsignedBundle,
      canonicalDigest: {
        algorithm: 'sha256',
        value: digestControlPlaneJson(unsignedBundle),
      },
      signature: {
        algorithm: 'Ed25519',
        keyId,
        value: signatureValue,
      },
    };
  };

  const unsignedBundle = canonicalUnsignedBundle();
  return Object.freeze({
    bundle: signBundle(unsignedBundle),
    unsignedBundle,
    signBundle,
    publicKeySpkiBase64,
    keyId,
    validationInput: createValidationInput(keyId, publicKeySpkiBase64),
  });
}

export const CONTROL_PLANE_FIXTURE_NOW = FIXED_NOW;
