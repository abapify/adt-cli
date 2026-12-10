import type {
  WriteSafetyInventoryEntry,
  WriteSafetyRiskClass,
  WriteSafetySurface,
  WriteSafetySurfaceBinding,
} from './types';

/** Version of the write-safety policy/evaluator contract. */
export const WRITE_SAFETY_POLICY_SCHEMA_VERSION = 'write-safety-policy/v1';

/**
 * Unknown-operation posture. The default fails closed for ambiguous and
 * mutating-shaped operations while preserving positive read-shaped operations
 * because the read inventory is intentionally sparse. `deny` is the stricter
 * server/agent posture and denies every uninventoryed operation.
 */
export type WriteSafetyUnknownOperationPolicy =
  'deny-unless-read-shaped' | 'deny';

/**
 * Shared write-safety policy configuration.
 *
 * All fields are optional and are merged over `DEFAULT_WRITE_SAFETY_POLICY`.
 * `schemaVersion` may be omitted for ergonomic in-process use; when present it
 * must equal `WRITE_SAFETY_POLICY_SCHEMA_VERSION`.
 *
 * Semantics:
 * - `readOnly` is a hard kill switch for inventoried mutating operations.
 * - `allowWrites` is the general non-read mutation opt-in. Granular controls
 *   never bypass it.
 * - The remaining `allow*` booleans are additional gates for their risk class.
 * - Object type and transport entries are exact, case-normalized values.
 * - Package entries are exact, case-normalized values or a single trailing
 *   prefix wildcard such as `Z*`. They are not regular expressions.
 * - Deny entries take precedence over allow entries.
 * - `denyActions` entries are exact, case-sensitive operation or
 *   operation/action rules; they are evaluated before every allow/read path.
 *   One unescaped dot separates operation and action; literal dots inside a
 *   segment are written as `\.`.
 *
 * Boundary: this is a decision contract only. It does not authenticate the
 * operator, prove SAP permissions, enforce the decision, or fully classify
 * arbitrary dynamic REST/plugin behavior beyond inventory metadata.
 */
export interface WriteSafetyPolicy {
  readonly schemaVersion?: typeof WRITE_SAFETY_POLICY_SCHEMA_VERSION;
  readonly readOnly?: boolean;
  readonly allowWrites?: boolean;
  readonly allowActivation?: boolean;
  readonly allowTransportMutation?: boolean;
  readonly allowDestructiveDelete?: boolean;
  readonly allowExternalSideEffects?: boolean;
  readonly allowObjectTypes?: readonly string[];
  readonly denyObjectTypes?: readonly string[];
  readonly allowPackagePatterns?: readonly string[];
  readonly denyPackagePatterns?: readonly string[];
  readonly allowTransports?: readonly string[];
  readonly denyTransports?: readonly string[];
  readonly denyActions?: readonly string[];
  readonly unknownOperations?: WriteSafetyUnknownOperationPolicy;
}

export interface ResolvedWriteSafetyPolicy {
  readonly schemaVersion: typeof WRITE_SAFETY_POLICY_SCHEMA_VERSION;
  readonly readOnly: boolean;
  readonly allowWrites: boolean;
  readonly allowActivation: boolean;
  readonly allowTransportMutation: boolean;
  readonly allowDestructiveDelete: boolean;
  readonly allowExternalSideEffects: boolean;
  readonly allowObjectTypes: readonly string[];
  readonly denyObjectTypes: readonly string[];
  readonly allowPackagePatterns: readonly string[];
  readonly denyPackagePatterns: readonly string[];
  readonly allowTransports: readonly string[];
  readonly denyTransports: readonly string[];
  readonly denyActions: readonly string[];
  readonly unknownOperations: WriteSafetyUnknownOperationPolicy;
}

const EMPTY_POLICY_LIST: readonly string[] = Object.freeze([]);

/** Safe default posture: reads can pass; writes and unknown ambiguity fail closed. */
export const DEFAULT_WRITE_SAFETY_POLICY: ResolvedWriteSafetyPolicy =
  Object.freeze({
    schemaVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    readOnly: true,
    allowWrites: false,
    allowActivation: false,
    allowTransportMutation: false,
    allowDestructiveDelete: false,
    allowExternalSideEffects: false,
    allowObjectTypes: EMPTY_POLICY_LIST,
    denyObjectTypes: EMPTY_POLICY_LIST,
    allowPackagePatterns: EMPTY_POLICY_LIST,
    denyPackagePatterns: EMPTY_POLICY_LIST,
    allowTransports: EMPTY_POLICY_LIST,
    denyTransports: EMPTY_POLICY_LIST,
    denyActions: EMPTY_POLICY_LIST,
    unknownOperations: 'deny-unless-read-shaped',
  });

/** Explicit non-goals/boundaries of the pure policy evaluator. */
export const WRITE_SAFETY_POLICY_EVALUATOR_BOUNDARIES = [
  'Does not authenticate operator identity or consume caller identity claims.',
  'Does not prove SAP permissions or authorizations.',
  'Does not enforce decisions until a transport/runtime enforcement point wires it in.',
  'Cannot fully classify arbitrary dynamic REST or plugin behavior beyond inventory metadata.',
] as const;

/** Transport-neutral invocation descriptor evaluated against the inventory. */
export interface WriteSafetyOperationInvocation {
  readonly surface: WriteSafetySurface;
  /** Exact surface operation, for example `source put` or `update_source`. */
  readonly operation: string;
  /** Canonical exact action for mixed-action operations, when one exists. */
  readonly action?: string;
  readonly objectType?: string;
  readonly objectName?: string;
  readonly packageName?: string;
  readonly transportRequest?: string;
  /**
   * Normalized invocation input flags. Boolean input-dependent behavior is
   * evaluated only for boolean values (for example `activate` and `dryRun`).
   */
  readonly input?: Readonly<Record<string, unknown>>;
}

export const WRITE_SAFETY_POLICY_REASON_CODES = [
  'WRITE_SAFETY_ALLOWED',
  'WRITE_SAFETY_ACTION_DENIED',
  'WRITE_SAFETY_ALLOWED_READ',
  'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
  'WRITE_SAFETY_READ_ONLY_MODE',
  'WRITE_SAFETY_WRITES_NOT_ENABLED',
  'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
  'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
  'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
  'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
  'WRITE_SAFETY_OBJECT_TYPE_DENIED',
  'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
  'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
  'WRITE_SAFETY_PACKAGE_DENIED',
  'WRITE_SAFETY_PACKAGE_NOT_ALLOWED',
  'WRITE_SAFETY_PACKAGE_REQUIRED',
  'WRITE_SAFETY_TRANSPORT_DENIED',
  'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
  'WRITE_SAFETY_TRANSPORT_REQUIRED',
  'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
] as const;

export type WriteSafetyPolicyReasonCode =
  (typeof WRITE_SAFETY_POLICY_REASON_CODES)[number];

/** Structured machine-readable policy decision. */
export interface WriteSafetyPolicyDecision {
  readonly decision: 'allow' | 'deny';
  readonly reasonCode: WriteSafetyPolicyReasonCode;
  readonly reason: string;
  readonly policyVersion: typeof WRITE_SAFETY_POLICY_SCHEMA_VERSION;
  readonly matchedEntry?: WriteSafetyInventoryEntry;
  readonly matchedBinding?: WriteSafetySurfaceBinding;
  readonly effectiveRiskClasses: readonly WriteSafetyRiskClass[];
  readonly unknownOperation: boolean;
  /**
   * True when the matched inventory entry documents input-dependent behavior.
   * This is capability metadata, not proof that an input rule fired for this
   * invocation; the current invocation outcome is represented by
   * `effectiveRiskClasses` and `mutationSuppressed`.
   */
  readonly inputDependent: boolean;
  /** True when a documented input flag such as dryRun suppressed mutation. */
  readonly mutationSuppressed: boolean;
}

/** Error raised when a runtime policy document is malformed or unsupported. */
export class WriteSafetyPolicyError extends Error {
  override readonly name = 'WriteSafetyPolicyError';
}
