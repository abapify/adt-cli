import { timingSafeEqual } from 'node:crypto';
import {
  hostedControlPlaneError,
  type HostedControlPlaneAuthorizer,
  type HostedControlPlaneOperatorIdentity,
  type HostedControlPlaneOperatorRole,
  type HostedControlPlaneTenantBinding,
} from './hosted-control-plane-types';
import {
  assertNoHostedOperatorSelfAssertedClaims,
  HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
  hostedControlPlaneSha256,
  validateHostedControlPlaneOperatorIdentity,
  validateHostedControlPlaneTenantMetadata,
} from './hosted-control-plane-validation';

export interface RequireHostedControlPlaneOperatorOptions {
  readonly operation: string;
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly requiredRoles: readonly HostedControlPlaneOperatorRole[];
  readonly authorizer?: HostedControlPlaneAuthorizer;
  /** Operation data must not contain identity, role, tenant, credential, or permission claims. */
  readonly operationPayload?: unknown;
  readonly requestedAt?: string;
}

export interface AuthorizedHostedControlPlaneOperator {
  readonly identity: HostedControlPlaneOperatorIdentity;
  readonly tenantId: string;
  readonly roles: readonly HostedControlPlaneOperatorRole[];
}

/**
 * Validate injected typed operator authority fail-closed.
 *
 * The operation payload is never consulted for identity, tenant, role,
 * credential, or permission claims. Missing authorizer/identity/binding/role
 * is a denial before mutation.
 */
export async function requireHostedControlPlaneOperator(
  options: RequireHostedControlPlaneOperatorOptions,
): Promise<AuthorizedHostedControlPlaneOperator> {
  assertNoHostedOperatorSelfAssertedClaims(options.operationPayload);
  validateHostedControlPlaneTenantMetadata({
    tenantId: options.tenantId,
    deploymentId: options.deploymentId,
  });
  if (options.requiredRoles.length === 0) {
    hostedControlPlaneError(
      'HOSTED_OPERATOR_ROLE_MISSING',
      'hosted control-plane operation is not authorized',
    );
  }
  if (options.authorizer === undefined) {
    hostedControlPlaneError(
      'HOSTED_OPERATOR_AUTHORIZER_MISSING',
      'hosted control-plane operation is not authorized',
    );
  }
  const identity = await options.authorizer.authorize({
    operation: options.operation,
    tenantId: options.tenantId,
    requiredRoles: options.requiredRoles,
    requestedAt: options.requestedAt ?? new Date().toISOString(),
  });
  if (identity === undefined) {
    hostedControlPlaneError(
      'HOSTED_OPERATOR_IDENTITY_MISSING',
      'hosted control-plane operation is not authorized',
    );
  }
  validateHostedControlPlaneOperatorIdentity(identity);
  const binding = identity.tenantBindings.find(
    (candidate) => candidate.tenantId === options.tenantId,
  );
  if (binding === undefined) {
    hostedControlPlaneError(
      'HOSTED_OPERATOR_TENANT_BINDING_MISSING',
      'hosted control-plane operation is not authorized',
    );
  }
  const roles = new Set(binding.roles);
  if (!options.requiredRoles.every((role) => roles.has(role))) {
    hostedControlPlaneError(
      'HOSTED_OPERATOR_ROLE_MISSING',
      'hosted control-plane operation is not authorized',
    );
  }
  return Object.freeze({
    identity,
    tenantId: options.tenantId,
    roles: Object.freeze([...binding.roles]),
  });
}

/** Digest-only operator configuration entry; raw credentials must never be configured here. */
export interface HostedControlPlaneDigestOperatorEntry {
  readonly operatorIdDigest: string;
  /** SHA-256 hex digest of the operator credential. */
  readonly credentialDigest: string;
  readonly tenantBindings: readonly HostedControlPlaneTenantBinding[];
}

export interface CreateDigestHostedControlPlaneAuthorizerOptions {
  readonly entries: readonly HostedControlPlaneDigestOperatorEntry[];
  /**
   * Out-of-band credential source supplied by the transport adapter. The
   * helper invokes it per authorization attempt and never persists its value.
   */
  readonly credential: () => string | undefined;
}

function digestEquals(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function digestIdentity(
  entry: HostedControlPlaneDigestOperatorEntry,
): HostedControlPlaneOperatorIdentity {
  return Object.freeze({
    operatorIdDigest: entry.operatorIdDigest,
    tenantBindings: Object.freeze(
      entry.tenantBindings.map((binding) =>
        Object.freeze({
          tenantId: binding.tenantId,
          roles: Object.freeze([...binding.roles]),
          bindingDigest: binding.bindingDigest,
        }),
      ),
    ),
  });
}

function assertDigestOnlyEntry(
  entry: HostedControlPlaneDigestOperatorEntry,
): void {
  for (const key of Object.keys(entry)) {
    if (
      !['operatorIdDigest', 'credentialDigest', 'tenantBindings'].includes(key)
    ) {
      hostedControlPlaneError(
        'HOSTED_CONTRACT_INPUT_INVALID',
        'operator authorizer configuration must contain credential digests only',
      );
    }
  }
  if (!/^[0-9a-f]{64}$/u.test(entry.credentialDigest)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'operator authorizer credential digest must be a sha256 hex digest',
    );
  }
}

function assertUniqueEntryAuthority(
  entry: HostedControlPlaneDigestOperatorEntry,
  credentialDigests: ReadonlySet<string>,
  operatorIdDigests: ReadonlySet<string>,
): void {
  if (
    credentialDigests.has(entry.credentialDigest) ||
    operatorIdDigests.has(entry.operatorIdDigest)
  ) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'operator authorizer configuration contains ambiguous duplicate authority',
    );
  }
}

function normalizeDigestEntry(
  entry: HostedControlPlaneDigestOperatorEntry,
): HostedControlPlaneDigestOperatorEntry {
  const identity = digestIdentity(entry);
  validateHostedControlPlaneOperatorIdentity(identity);
  return Object.freeze({
    operatorIdDigest: identity.operatorIdDigest,
    credentialDigest: entry.credentialDigest,
    tenantBindings: identity.tenantBindings,
  });
}

/**
 * Reference digest-based authorizer. It stores only configured digests and
 * uses timing-safe equality for credential digest verification. Credentials
 * must be independent cryptographically random high-entropy machine secrets;
 * these verifier digests are not password hashing or protection for reused/
 * low-entropy passwords. This helper is local reference evidence, not an
 * identity-provider or production secret-custody implementation.
 */
export function createDigestHostedControlPlaneAuthorizer(
  options: CreateDigestHostedControlPlaneAuthorizerOptions,
): HostedControlPlaneAuthorizer {
  if (options.entries.length > HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'operator authorizer entries exceed the bounded item count',
    );
  }
  const credentialDigests = new Set<string>();
  const operatorIdDigests = new Set<string>();
  const entries = Object.freeze(
    options.entries.map((entry) => {
      assertDigestOnlyEntry(entry);
      assertUniqueEntryAuthority(entry, credentialDigests, operatorIdDigests);
      credentialDigests.add(entry.credentialDigest);
      operatorIdDigests.add(entry.operatorIdDigest);
      return normalizeDigestEntry(entry);
    }),
  );
  return Object.freeze({
    authorize: () => {
      const credential = options.credential();
      if (credential === undefined || credential === '') return undefined;
      if (Buffer.byteLength(credential, 'utf8') > 256) return undefined;
      const presentedDigest = hostedControlPlaneSha256(credential);
      let matched: HostedControlPlaneDigestOperatorEntry | undefined;
      for (const entry of entries) {
        if (digestEquals(entry.credentialDigest, presentedDigest)) {
          matched = entry;
        }
      }
      return matched === undefined ? undefined : digestIdentity(matched);
    },
  });
}
