import {
  canonicalizeControlPlaneJson,
  compareControlPlaneCanonicalJson,
  digestControlPlaneJson,
} from './canonical';
import {
  controlPlaneBundleAuthorityIsCurrent,
  evaluateControlPlaneOperationAuthority,
} from './authority';
import { assertHexDigest } from './bundle-metadata';
import { freezeControlPlaneData } from './runtime-freeze';
import type {
  ControlPlaneAuthorizationSnapshot,
  ControlPlaneAuthorityDecision,
  ControlPlaneDiscoveryCanonicalInputs,
  ControlPlaneDiscoveryDestinationScopeState,
  ControlPlaneDiscoveryProjection,
} from './runtime-types';
import {
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
  type ControlPlaneExactOperationRef,
  type ControlPlanePruningRule,
} from './types';
import { contractError, isRecord } from './validate-core';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';
import {
  appendAuditEvidence,
  captureControlPlaneRuntimeAudit,
  controlPlaneAuditPrincipalDigest,
  type ControlPlaneAuditCaptureEvidence,
} from './audit-runtime-evidence';
import type { ControlPlaneAuditCapture } from './audit-producer';

const DESTINATION_SCOPE_STATE_KEYS = new Set([
  'classes',
  'destinationKeys',
  'scopedOperationClass',
  'scopedToolNames',
  'safeExecuteOperationId',
]);

const PROHIBITED_TRANSIENT_QUOTA_KEYS = new Set([
  'quotaExhaustion',
  'quotaExhausted',
  'transientQuotaExhaustion',
  'transientQuotaExhausted',
]);

const CANONICAL_INPUT_KEYS = new Set([
  'runtimeSurface',
  'staticPolicyDigest',
  'destinationScopeState',
  'environmentClass',
]);

function compareStrings(left: string, right: string): number {
  return compareControlPlaneCanonicalJson(left, right);
}

function invalidDestinationScopeState(path: string): never {
  contractError(
    'CP_RUNTIME_INVALID_DESTINATION_SCOPE_STATE',
    `${path} must match the closed stable destination/scope state contract.`,
  );
}

function invalidCanonicalInputs(path: string): never {
  contractError(
    'CP_RUNTIME_INVALID_DISCOVERY_CANONICAL_INPUTS',
    `${path} must match the closed strict v1 discovery canonical-input contract.`,
  );
}

function validEnvironmentClass(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === 'string' &&
      (CONTROL_PLANE_ENVIRONMENT_CLASSES as readonly string[]).includes(value))
  );
}

function validateCanonicalInputEnvelope(value: unknown): void {
  if (!isRecord(value)) invalidCanonicalInputs('canonicalInputs');
  for (const key of Object.keys(value)) {
    if (!CANONICAL_INPUT_KEYS.has(key)) {
      invalidCanonicalInputs(`canonicalInputs.${key}`);
    }
  }
  if (typeof value.staticPolicyDigest !== 'string') {
    invalidCanonicalInputs('canonicalInputs.staticPolicyDigest');
  }
  if (
    value.runtimeSurface !== 'mcp_stdio' &&
    value.runtimeSurface !== 'mcp_http'
  ) {
    invalidCanonicalInputs('canonicalInputs.runtimeSurface');
  }
  if (!validEnvironmentClass(value.environmentClass)) {
    invalidCanonicalInputs('canonicalInputs.environmentClass');
  }
}

function normalizeCanonicalInputs(
  value: unknown,
): ControlPlaneDiscoveryCanonicalInputs {
  validateCanonicalInputEnvelope(value);
  const input = value as {
    readonly runtimeSurface: 'mcp_stdio' | 'mcp_http';
    readonly staticPolicyDigest: string;
    readonly destinationScopeState?: unknown;
    readonly environmentClass?: NonNullable<
      ControlPlaneDiscoveryCanonicalInputs['environmentClass']
    >;
  };
  const destinationScopeState = normalizeDestinationScopeState(
    input.destinationScopeState,
  );
  return freezeControlPlaneData({
    runtimeSurface: input.runtimeSurface,
    staticPolicyDigest: input.staticPolicyDigest,
    ...(destinationScopeState === undefined ? {} : { destinationScopeState }),
    ...(input.environmentClass === undefined
      ? {}
      : { environmentClass: input.environmentClass }),
  });
}

function canonicalStringSet(value: unknown, path: string): readonly string[] {
  if (!Array.isArray(value)) invalidDestinationScopeState(path);
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '') {
      invalidDestinationScopeState(path);
    }
  }
  return Object.freeze(
    [...new Set(value as readonly string[])].sort(compareStrings),
  );
}

function nullableNonEmptyString(value: unknown, path: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || value.trim() === '') {
    invalidDestinationScopeState(path);
  }
  return value;
}

function normalizeDestinationScopeState(
  value: unknown,
): ControlPlaneDiscoveryDestinationScopeState | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value))
    invalidDestinationScopeState('canonicalInputs.destinationScopeState');
  for (const key of Object.keys(value)) {
    if (PROHIBITED_TRANSIENT_QUOTA_KEYS.has(key)) {
      contractError(
        'CP_RUNTIME_TRANSIENT_QUOTA_PRUNING_INPUT',
        'canonicalInputs.destinationScopeState must not carry transient quota exhaustion as a pruning input.',
      );
    }
    if (!DESTINATION_SCOPE_STATE_KEYS.has(key)) {
      invalidDestinationScopeState(
        `canonicalInputs.destinationScopeState.${key}`,
      );
    }
  }
  return freezeControlPlaneData({
    classes: canonicalStringSet(
      value.classes,
      'canonicalInputs.destinationScopeState.classes',
    ),
    destinationKeys: canonicalStringSet(
      value.destinationKeys,
      'canonicalInputs.destinationScopeState.destinationKeys',
    ),
    scopedOperationClass: nullableNonEmptyString(
      value.scopedOperationClass,
      'canonicalInputs.destinationScopeState.scopedOperationClass',
    ),
    scopedToolNames: canonicalStringSet(
      value.scopedToolNames,
      'canonicalInputs.destinationScopeState.scopedToolNames',
    ),
    safeExecuteOperationId: nullableNonEmptyString(
      value.safeExecuteOperationId,
      'canonicalInputs.destinationScopeState.safeExecuteOperationId',
    ),
  });
}

function canonicalOperationKey(
  operation: ControlPlaneExactOperationRef,
): string {
  return canonicalizeControlPlaneJson([
    operation.surface,
    operation.operation,
    operation.action ?? null,
  ]);
}

export function controlPlaneDiscoveryFingerprint(input: {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly canonicalInputs: ControlPlaneDiscoveryCanonicalInputs;
}): string {
  validateCanonicalInputEnvelope(input.canonicalInputs);
  assertHexDigest(
    input.canonicalInputs.staticPolicyDigest,
    'canonicalInputs.staticPolicyDigest',
  );
  const destinationScopeState = normalizeDestinationScopeState(
    input.canonicalInputs.destinationScopeState,
  );
  const tuple = [
    input.canonicalInputs.runtimeSurface,
    input.canonicalInputs.staticPolicyDigest,
    input.snapshot.bundleGeneration ?? null,
    input.snapshot.principal,
    input.snapshot.effectiveRoleFingerprint,
    input.snapshot.roleAssignments
      .map((assignment) => assignment.generation)
      .sort((left, right) => left - right),
    destinationScopeState ?? null,
    input.canonicalInputs.environmentClass ??
      input.snapshot.deployment.environmentClass ??
      null,
    CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
  ];
  return digestControlPlaneJson(tuple);
}

type VisibilityRule = ControlPlanePruningRule['visibility'];

interface ProjectionBasis {
  readonly fingerprint: string;
  readonly visibilityFor: (
    operation: ControlPlaneExactOperationRef,
  ) => VisibilityRule | undefined;
}

interface ProjectionBasisLookup {
  readonly basis: ProjectionBasis;
  readonly cacheHit: boolean;
}

function createBasis(
  snapshot: ControlPlaneAuthorizationSnapshot,
  canonicalInputs: ControlPlaneDiscoveryCanonicalInputs,
): ProjectionBasis {
  const fingerprint = controlPlaneDiscoveryFingerprint({
    snapshot,
    canonicalInputs,
  });
  const rules = new Map<string, VisibilityRule>();
  if (snapshot.pruningSurfaces.includes(canonicalInputs.runtimeSurface)) {
    for (const rule of snapshot.pruningRules) {
      for (const operation of rule.operations) {
        rules.set(canonicalOperationKey(operation), rule.visibility);
      }
    }
  }
  return freezeControlPlaneData({
    fingerprint,
    visibilityFor: (operation: ControlPlaneExactOperationRef) =>
      rules.get(canonicalOperationKey(operation)),
  });
}

/**
 * Bounded LRU cache of non-temporal rule indexing keyed by canonical
 * identity-bound fingerprints plus exact activated-bundle content. Temporal
 * authority is re-evaluated outside the cached basis on every projection,
 * while distinct principals cannot grow this process-local cache without
 * limit.
 */
function isValidProjectionCacheBound(maxEntries: number): boolean {
  if (!Number.isSafeInteger(maxEntries)) return false;
  return (
    maxEntries >= 1 &&
    maxEntries <= ControlPlaneDiscoveryProjectionCache.MAX_ENTRIES_LIMIT
  );
}

export class ControlPlaneDiscoveryProjectionCache {
  static readonly DEFAULT_MAX_ENTRIES = 256;
  static readonly MAX_ENTRIES_LIMIT = 4096;

  readonly #bases = new Map<string, ProjectionBasis>();
  readonly #maxEntries: number;

  constructor(options: { readonly maxEntries?: number } = {}) {
    const maxEntries =
      options.maxEntries ??
      ControlPlaneDiscoveryProjectionCache.DEFAULT_MAX_ENTRIES;
    if (!isValidProjectionCacheBound(maxEntries)) {
      contractError(
        'CP_RUNTIME_INVALID_PROJECTION_CACHE_BOUND',
        `Projection cache maxEntries must be an integer from 1 to ${ControlPlaneDiscoveryProjectionCache.MAX_ENTRIES_LIMIT}.`,
      );
    }
    this.#maxEntries = maxEntries;
  }

  basis(
    snapshot: ControlPlaneAuthorizationSnapshot,
    canonicalInputs: ControlPlaneDiscoveryCanonicalInputs,
  ): ProjectionBasis {
    return this.basisWithStatus(snapshot, canonicalInputs).basis;
  }

  /** Lookup plus truthful cache-hit metadata for observability callers. */
  basisWithStatus(
    snapshot: ControlPlaneAuthorizationSnapshot,
    canonicalInputs: ControlPlaneDiscoveryCanonicalInputs,
  ): ProjectionBasisLookup {
    const fingerprint = controlPlaneDiscoveryFingerprint({
      snapshot,
      canonicalInputs,
    });
    // The public fingerprint intentionally contains validated bundle
    // generation/policy evidence rather than the full bundle digest. The
    // internal cache key additionally binds exact bundle content so two
    // independently validated bundles cannot reuse each other's rule index.
    const cacheKey = digestControlPlaneJson([
      fingerprint,
      snapshot.bundleDigest ?? null,
    ]);
    const cached = this.#bases.get(cacheKey);
    if (cached) {
      this.#bases.delete(cacheKey);
      this.#bases.set(cacheKey, cached);
      return { basis: cached, cacheHit: true };
    }
    const basis = createBasis(snapshot, canonicalInputs);
    this.#bases.set(cacheKey, basis);
    while (this.#bases.size > this.#maxEntries) {
      const oldest = this.#bases.keys().next().value;
      if (oldest === undefined) break;
      this.#bases.delete(oldest);
    }
    return { basis, cacheHit: false };
  }
}

function hideForScopeEvidenceMissing(reasonCode: string): boolean {
  return (
    reasonCode === 'CONTROL_PLANE_POSITIVE_ROLE_REQUIRED' ||
    reasonCode === 'CONTROL_PLANE_SCOPE_CONTEXT_MISSING' ||
    reasonCode === 'CONTROL_PLANE_SAFE_BASELINE_DENIED'
  );
}

const DISCOVERY_DENIAL_PRECEDENCE = [
  'CONTROL_PLANE_ROLE_EXPLICITLY_DENIED',
  'CONTROL_PLANE_SAFE_BASELINE_DENIED',
  'CONTROL_PLANE_LOCAL_POLICY_DENIED',
  'CONTROL_PLANE_SCOPE_CONTEXT_MISSING',
  'CONTROL_PLANE_POSITIVE_ROLE_REQUIRED',
] as const;

const INVOCATION_CONTEXT_REQUIRED_REASON_CODES = new Set<string | undefined>([
  'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
  'WRITE_SAFETY_PACKAGE_REQUIRED',
  'WRITE_SAFETY_TRANSPORT_REQUIRED',
]);

interface DiscoveryLocalDecision {
  readonly decision: 'allow' | 'deny';
  readonly reasonCode?: string;
}

function missingInvocationContextDenial(
  decision: DiscoveryLocalDecision | undefined,
): boolean {
  if (decision?.decision !== 'deny') return false;
  return INVOCATION_CONTEXT_REQUIRED_REASON_CODES.has(decision.reasonCode);
}

/**
 * tools/list has no caller-supplied object/package/transport arguments. A
 * local denial caused only by missing invocation context is therefore
 * inconclusive for discovery; exact direct invocation still evaluates the
 * caller's real arguments authoritatively.
 */
function discoveryLocalDecision(decision: DiscoveryLocalDecision | undefined): {
  readonly decision: 'allow' | 'deny';
} {
  if (missingInvocationContextDenial(decision)) return { decision: 'allow' };
  return { decision: decision?.decision ?? 'allow' };
}

type DiscoveryAuthorityInput = {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly canonicalInputs: ControlPlaneDiscoveryCanonicalInputs;
  readonly now: string;
  readonly localDecisionForOperation?: (
    operation: ControlPlaneExactOperationRef,
  ) => DiscoveryLocalDecision;
  readonly inputForOperation?: (
    operation: ControlPlaneExactOperationRef,
  ) => Readonly<Record<string, unknown>> | undefined;
  readonly operation: ControlPlaneExactOperationRef;
};

function evaluateDiscoveryAuthority(
  input: DiscoveryAuthorityInput,
  destinationRef?: string,
): ControlPlaneAuthorityDecision {
  const operationInput = input.inputForOperation?.(input.operation);
  return evaluateControlPlaneOperationAuthority({
    context: {
      invocation: {
        ...input.operation,
        ...(operationInput === undefined ? {} : { input: operationInput }),
      },
      ...(destinationRef === undefined ? {} : { destinationRef }),
    },
    localDecision: discoveryLocalDecision(
      input.localDecisionForOperation?.(input.operation),
    ),
    snapshot: input.snapshot,
    now: input.now,
  });
}

/**
 * tools/list has no invocation destination argument. In validated destination
 * mode visibility is therefore existential across the trusted destination
 * keys already granted to the request; direct invocation still re-evaluates
 * the exact destination authoritatively.
 */
function discoveryAuthority(
  input: DiscoveryAuthorityInput,
): ControlPlaneAuthorityDecision {
  const destinationKeys =
    input.canonicalInputs.destinationScopeState?.destinationKeys ?? [];
  if (destinationKeys.length === 0) return evaluateDiscoveryAuthority(input);
  const decisions = destinationKeys.map((destinationKey) =>
    evaluateDiscoveryAuthority(input, destinationKey),
  );
  const allowed = decisions.find((decision) => decision.decision === 'allow');
  if (allowed) return allowed;
  for (const reasonCode of DISCOVERY_DENIAL_PRECEDENCE) {
    const decision = decisions.find(
      (candidate) => candidate.reasonCode === reasonCode,
    );
    if (decision) return decision;
  }
  return decisions[0];
}

export function createControlPlaneDiscoveryProjection(input: {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly canonicalInputs: ControlPlaneDiscoveryCanonicalInputs;
  readonly now: string;
  readonly cache?: ControlPlaneDiscoveryProjectionCache;
  /** Optional best-effort audit capture seam for projection generation evidence. */
  readonly auditCapture?: ControlPlaneAuditCapture;
  /**
   * Existing local write-safety/scope decision for the exact operation. When
   * omitted, the transport certifies that no additional local restriction is
   * being represented in this projection; it must not be used to broaden a
   * local deny into visibility.
   */
  readonly localDecisionForOperation?: (
    operation: ControlPlaneExactOperationRef,
  ) => DiscoveryLocalDecision;
  /**
   * Canonical fixed invocation input already implied by the selected tool
   * action (for example a dry-run-only facade action). Caller-controlled
   * input must not be supplied here merely to influence discovery.
   */
  readonly inputForOperation?: (
    operation: ControlPlaneExactOperationRef,
  ) => Readonly<Record<string, unknown>> | undefined;
}): ControlPlaneDiscoveryProjection {
  const canonicalInputs = normalizeCanonicalInputs(input.canonicalInputs);
  const lookup = input.cache?.basisWithStatus(input.snapshot, canonicalInputs);
  const basis = lookup?.basis ?? createBasis(input.snapshot, canonicalInputs);
  const cacheHit = lookup?.cacheHit === true;
  const isVisible = (operation: ControlPlaneExactOperationRef): boolean => {
    const authority = discoveryAuthority({
      snapshot: input.snapshot,
      canonicalInputs,
      now: input.now,
      ...(input.localDecisionForOperation
        ? { localDecisionForOperation: input.localDecisionForOperation }
        : {}),
      ...(input.inputForOperation
        ? { inputForOperation: input.inputForOperation }
        : {}),
      operation,
    });
    // Dynamic discovery is never broader than current local authority.
    if (authority.reasonCode === 'CONTROL_PLANE_LOCAL_POLICY_DENIED') {
      return false;
    }
    // Expired or unavailable bundle authority never leaves privileged
    // discovery entries optimistically visible, independent of stale rules.
    if (authority.reasonCode === 'CONTROL_PLANE_SAFE_BASELINE_DENIED') {
      return false;
    }
    const visibility = basis.visibilityFor(operation);
    if (
      visibility === undefined ||
      visibility === 'show_when_statically_served'
    ) {
      return true;
    }
    if (visibility === 'hide_when_role_denied') {
      return authority.reasonCode !== 'CONTROL_PLANE_ROLE_EXPLICITLY_DENIED';
    }
    return !hideForScopeEvidenceMissing(authority.reasonCode);
  };
  const authorityStatus = controlPlaneBundleAuthorityIsCurrent(
    input.snapshot,
    input.now,
  )
    ? 'current'
    : 'expired_or_missing';
  let auditCapture: readonly ControlPlaneAuditCaptureEvidence[] | undefined;
  if (input.auditCapture) {
    const projectionInputDigest = digestControlPlaneJson({
      canonicalInputs,
      bundleGeneration: input.snapshot.bundleGeneration ?? null,
      bundleDigest: input.snapshot.bundleDigest ?? null,
      effectiveRoleFingerprint: input.snapshot.effectiveRoleFingerprint,
      principalDigest: controlPlaneAuditPrincipalDigest({
        deployment: input.snapshot.deployment,
        principal: input.snapshot.principal,
      }),
    });
    const correlation = {
      ...(input.snapshot.bundleGeneration
        ? { bundleGeneration: input.snapshot.bundleGeneration }
        : {}),
      ...(input.snapshot.bundleDigest
        ? { bundleDigest: input.snapshot.bundleDigest }
        : {}),
      ...(input.snapshot.policyGenerations
        ? { policyGenerations: input.snapshot.policyGenerations }
        : {}),
      projectionFingerprint: basis.fingerprint,
      principalDigest: controlPlaneAuditPrincipalDigest({
        deployment: input.snapshot.deployment,
        principal: input.snapshot.principal,
      }),
    };
    const payload = Object.freeze({
      schemaVersion:
        CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['dynamic-pruning'],
      payloadFamily: 'dynamic-pruning' as const,
      action: (cacheHit ? 'projection_cache_hit' : 'projection_generated') as
        'projection_generated' | 'projection_cache_hit',
      evidenceClass: 'local_runtime' as const,
      fingerprint: basis.fingerprint,
      runtimeSurface: canonicalInputs.runtimeSurface,
      authorityStatus,
      projectionInputDigest,
      staticPolicyDigest: canonicalInputs.staticPolicyDigest,
      effectiveRoleFingerprint: input.snapshot.effectiveRoleFingerprint,
    });
    let evidence: readonly ControlPlaneAuditCaptureEvidence[] = Object.freeze(
      [],
    );
    evidence = appendAuditEvidence(
      evidence,
      captureControlPlaneRuntimeAudit({
        capture: input.auditCapture,
        payload,
        correlation,
      }),
    );
    auditCapture = evidence;
  }
  return freezeControlPlaneData({
    fingerprint: basis.fingerprint,
    isVisible,
    ...(auditCapture ? { auditCapture } : {}),
  });
}

/** Deterministic order-preserving narrowing projection over exact operation identities. */
export function projectControlPlaneDiscoveryOperations(
  operations: readonly ControlPlaneExactOperationRef[],
  projection: ControlPlaneDiscoveryProjection,
): ControlPlaneExactOperationRef[] {
  return operations.filter((operation) => projection.isVisible(operation));
}
