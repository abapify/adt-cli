import { findWriteSafetyBinding } from './inventory';
import type {
  WriteSafetyInventoryEntry,
  WriteSafetyRiskClass,
  WriteSafetySurfaceBinding,
} from './types';
import {
  DEFAULT_WRITE_SAFETY_POLICY,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  WriteSafetyPolicyError,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicy,
  type WriteSafetyPolicyDecision,
  type WriteSafetyPolicyReasonCode,
} from './policy-types';

const UNKNOWN_OPERATION_POLICIES = ['deny-unless-read-shaped', 'deny'] as const;

const BOOLEAN_POLICY_KEYS = [
  'readOnly',
  'allowWrites',
  'allowActivation',
  'allowTransportMutation',
  'allowDestructiveDelete',
  'allowExternalSideEffects',
] as const;

const ARRAY_POLICY_KEYS = [
  'allowObjectTypes',
  'denyObjectTypes',
  'allowPackagePatterns',
  'denyPackagePatterns',
  'allowTransports',
  'denyTransports',
] as const;

const POSITIVE_READ_TOKENS = new Set([
  'get',
  'list',
  'read',
  'show',
  'query',
  'search',
  'describe',
  'status',
  'inspect',
  'find',
  'grep',
  'lookup',
  'discovery',
  'stat',
  'info',
  'metadata',
  'whereused',
  'log',
]);

const MUTATION_OR_DYNAMIC_TOKENS = new Set([
  'create',
  'write',
  'update',
  'upsert',
  'delete',
  'activate',
  'lock',
  'unlock',
  'release',
  'reassign',
  'publish',
  'unpublish',
  'execute',
  'run',
  'call',
  'invoke',
  'fetch',
  'repl',
  'proxy',
  'deploy',
  'checkin',
  'checkout',
  'configure',
  'set',
  'edit',
  'put',
  'post',
  'patch',
  'sync',
  'clone',
  'push',
  'pull',
  'commit',
  'import',
  'upload',
  'download',
  'export',
  'begin',
  'rollback',
  'login',
  'logout',
  'assign',
  'remove',
  'modify',
  'change',
  'insert',
  'merge',
  'clear',
  'reset',
  'purge',
  'destroy',
  'submit',
  'send',
  'drop',
  'rename',
  'move',
  'copy',
  'save',
  'persist',
  'mutate',
  'trigger',
  'start',
  'stop',
  'server',
]);

type WriteSafetyInputRule =
  | {
      readonly kind: 'add-risk';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
      readonly riskClass: WriteSafetyRiskClass;
    }
  | {
      readonly kind: 'replace-risk';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
      readonly riskClass: WriteSafetyRiskClass;
      readonly replacementRiskClass: WriteSafetyRiskClass;
    }
  | {
      readonly kind: 'suppress-mutation';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
    };

/**
 * Executable input effects for inventory-documented flags. This table is
 * deliberately small and keyed by stable inventory entry IDs; prose in
 * `inputDependent` remains evidence and is never parsed as policy.
 */
const INPUT_EFFECT_RULES: readonly WriteSafetyInputRule[] = [
  {
    kind: 'add-risk',
    entryId: 'sap.repository.object.write',
    flag: 'activate',
    expected: true,
    riskClass: 'activation',
  },
  {
    kind: 'replace-risk',
    entryId: 'sap.repository.checkin',
    flag: 'activate',
    expected: false,
    riskClass: 'activation',
    replacementRiskClass: 'write',
  },
  {
    kind: 'suppress-mutation',
    entryId: 'sap.repository.checkin',
    flag: 'dryRun',
    expected: true,
  },
];

const RISK_CONTROLS = [
  {
    riskClass: 'activation',
    policyKey: 'allowActivation',
    reasonCode: 'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    label: 'Activation',
  },
  {
    riskClass: 'transport_mutation',
    policyKey: 'allowTransportMutation',
    reasonCode: 'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    label: 'Transport mutation',
  },
  {
    riskClass: 'destructive_delete',
    policyKey: 'allowDestructiveDelete',
    reasonCode: 'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    label: 'Destructive delete',
  },
  {
    riskClass: 'external_side_effects',
    policyKey: 'allowExternalSideEffects',
    reasonCode: 'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    label: 'External side effects',
  },
] as const;

interface ExactInventoryMatch {
  readonly entry: WriteSafetyInventoryEntry;
  readonly binding: WriteSafetySurfaceBinding;
}

interface InputEffects {
  readonly riskClasses: readonly WriteSafetyRiskClass[];
  readonly mutationSuppressed: boolean;
}

interface DecisionFacts {
  readonly matchedEntry?: WriteSafetyInventoryEntry;
  readonly matchedBinding?: WriteSafetySurfaceBinding;
  readonly effectiveRiskClasses: readonly WriteSafetyRiskClass[];
  readonly unknownOperation: boolean;
  readonly inputDependent: boolean;
  readonly mutationSuppressed: boolean;
}

interface ScopeCheck {
  readonly dimension: 'object type' | 'package' | 'transport';
  readonly relevance: string;
  readonly value: string | undefined;
  readonly denyValues: readonly string[];
  readonly allowValues: readonly string[];
  readonly matches: (pattern: string, value: string) => boolean;
  readonly deniedReasonCode: WriteSafetyPolicyReasonCode;
  readonly notAllowedReasonCode: WriteSafetyPolicyReasonCode;
  readonly requiredReasonCode: WriteSafetyPolicyReasonCode;
}

const normalizeSapIdentifier = (value: string): string =>
  value.trim().toUpperCase();

function failPolicy(message: string): never {
  throw new WriteSafetyPolicyError(message);
}

function assertValidPackagePattern(pattern: string): void {
  const normalized = normalizeSapIdentifier(pattern);
  const starCount = normalized.split('').filter((char) => char === '*').length;
  const valid =
    normalized.length > 0 &&
    (starCount === 0 ||
      (starCount === 1 && normalized.endsWith('*') && normalized.length > 1));
  if (!valid) {
    failPolicy(
      `Unsupported package pattern "${pattern}". Use an exact package or one trailing prefix wildcard such as Z*.`,
    );
  }
}

function validatePolicy(policy: WriteSafetyPolicy): void {
  if (
    policy.schemaVersion !== undefined &&
    policy.schemaVersion !== WRITE_SAFETY_POLICY_SCHEMA_VERSION
  ) {
    failPolicy(
      `Unsupported write-safety policy schema version "${policy.schemaVersion}".`,
    );
  }

  for (const key of BOOLEAN_POLICY_KEYS) {
    if (policy[key] !== undefined && typeof policy[key] !== 'boolean') {
      failPolicy(`Write-safety policy field ${key} must be a boolean.`);
    }
  }

  for (const key of ARRAY_POLICY_KEYS) {
    const values = policy[key];
    if (values === undefined) continue;
    if (!Array.isArray(values)) {
      failPolicy(`Write-safety policy field ${key} must be an array.`);
    }
    for (const value of values) {
      if (typeof value !== 'string' || normalizeSapIdentifier(value) === '') {
        failPolicy(
          `Write-safety policy field ${key} must contain non-empty strings.`,
        );
      }
    }
  }

  for (const pattern of [
    ...(policy.allowPackagePatterns ?? []),
    ...(policy.denyPackagePatterns ?? []),
  ]) {
    assertValidPackagePattern(pattern);
  }

  const unknownOperations =
    policy.unknownOperations ?? DEFAULT_WRITE_SAFETY_POLICY.unknownOperations;
  if (
    !UNKNOWN_OPERATION_POLICIES.some((option) => option === unknownOperations)
  ) {
    failPolicy(`Unsupported unknownOperations policy "${unknownOperations}".`);
  }
}

const normalizeValues = (values: readonly string[]): readonly string[] =>
  values.map(normalizeSapIdentifier);

/** Validate and merge a partial policy over the safe default posture. */
export function resolveWriteSafetyPolicy(
  policy: WriteSafetyPolicy = {},
): ResolvedWriteSafetyPolicy {
  validatePolicy(policy);
  return {
    schemaVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    readOnly: policy.readOnly ?? DEFAULT_WRITE_SAFETY_POLICY.readOnly,
    allowWrites: policy.allowWrites ?? DEFAULT_WRITE_SAFETY_POLICY.allowWrites,
    allowActivation:
      policy.allowActivation ?? DEFAULT_WRITE_SAFETY_POLICY.allowActivation,
    allowTransportMutation:
      policy.allowTransportMutation ??
      DEFAULT_WRITE_SAFETY_POLICY.allowTransportMutation,
    allowDestructiveDelete:
      policy.allowDestructiveDelete ??
      DEFAULT_WRITE_SAFETY_POLICY.allowDestructiveDelete,
    allowExternalSideEffects:
      policy.allowExternalSideEffects ??
      DEFAULT_WRITE_SAFETY_POLICY.allowExternalSideEffects,
    allowObjectTypes: normalizeValues(
      policy.allowObjectTypes ?? DEFAULT_WRITE_SAFETY_POLICY.allowObjectTypes,
    ),
    denyObjectTypes: normalizeValues(
      policy.denyObjectTypes ?? DEFAULT_WRITE_SAFETY_POLICY.denyObjectTypes,
    ),
    allowPackagePatterns: normalizeValues(
      policy.allowPackagePatterns ??
        DEFAULT_WRITE_SAFETY_POLICY.allowPackagePatterns,
    ),
    denyPackagePatterns: normalizeValues(
      policy.denyPackagePatterns ??
        DEFAULT_WRITE_SAFETY_POLICY.denyPackagePatterns,
    ),
    allowTransports: normalizeValues(
      policy.allowTransports ?? DEFAULT_WRITE_SAFETY_POLICY.allowTransports,
    ),
    denyTransports: normalizeValues(
      policy.denyTransports ?? DEFAULT_WRITE_SAFETY_POLICY.denyTransports,
    ),
    unknownOperations:
      policy.unknownOperations ?? DEFAULT_WRITE_SAFETY_POLICY.unknownOperations,
  };
}

/**
 * Deterministic package matcher: exact match or a single trailing prefix
 * wildcard such as `Z*`, after case normalization. This is not regex matching.
 */
export function matchesWriteSafetyPackagePattern(
  pattern: string,
  packageName: string,
): boolean {
  assertValidPackagePattern(pattern);
  const normalizedPattern = normalizeSapIdentifier(pattern);
  const normalizedPackage = normalizeSapIdentifier(packageName);
  if (normalizedPattern.endsWith('*')) {
    return normalizedPackage.startsWith(normalizedPattern.slice(0, -1));
  }
  return normalizedPackage === normalizedPattern;
}

const exactNormalizedMatch = (pattern: string, value: string): boolean =>
  normalizeSapIdentifier(pattern) === normalizeSapIdentifier(value);

function findExactInventoryMatch(
  invocation: WriteSafetyOperationInvocation,
): ExactInventoryMatch | undefined {
  const entry = findWriteSafetyBinding(
    invocation.surface,
    invocation.operation,
    invocation.action,
  );
  if (!entry) return undefined;
  const binding = entry.surfaceBindings.find(
    (candidate) =>
      candidate.surface === invocation.surface &&
      candidate.operation === invocation.operation &&
      candidate.action === invocation.action,
  );
  return binding ? { entry, binding } : undefined;
}

const uniqueRiskClasses = (
  riskClasses: readonly WriteSafetyRiskClass[],
): readonly WriteSafetyRiskClass[] => [...new Set(riskClasses)];

function deriveInputEffects(
  entry: WriteSafetyInventoryEntry,
  input: Readonly<Record<string, unknown>> | undefined,
): InputEffects {
  let riskClasses: readonly WriteSafetyRiskClass[] = [entry.riskClass];
  let mutationSuppressed = false;

  for (const rule of INPUT_EFFECT_RULES) {
    if (rule.entryId !== entry.id || !entry.inputDependent) continue;
    if (input?.[rule.flag] !== rule.expected) continue;

    if (rule.kind === 'add-risk') {
      if (entry.conditionalRiskClasses?.includes(rule.riskClass)) {
        riskClasses = uniqueRiskClasses([...riskClasses, rule.riskClass]);
      }
      continue;
    }

    if (rule.kind === 'replace-risk') {
      riskClasses = uniqueRiskClasses(
        riskClasses.map((riskClass) =>
          riskClass === rule.riskClass ? rule.replacementRiskClass : riskClass,
        ),
      );
      continue;
    }

    mutationSuppressed = true;
    riskClasses = ['read'];
  }

  return { riskClasses, mutationSuppressed };
}

const hasPositiveReadShape = (
  invocation: WriteSafetyOperationInvocation,
): boolean => {
  const text = [invocation.operation, invocation.action]
    .filter((part): part is string => part !== undefined)
    .join(' ');
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/u);
  return (
    !tokens.some((token) => MUTATION_OR_DYNAMIC_TOKENS.has(token)) &&
    tokens.some((token) => POSITIVE_READ_TOKENS.has(token))
  );
};

function makeDecision(
  effect: 'allow' | 'deny',
  reasonCode: WriteSafetyPolicyReasonCode,
  reason: string,
  facts: DecisionFacts,
): WriteSafetyPolicyDecision {
  return {
    decision: effect,
    reasonCode,
    reason,
    policyVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    ...(facts.matchedEntry ? { matchedEntry: facts.matchedEntry } : {}),
    ...(facts.matchedBinding ? { matchedBinding: facts.matchedBinding } : {}),
    effectiveRiskClasses: facts.effectiveRiskClasses,
    unknownOperation: facts.unknownOperation,
    inputDependent: facts.inputDependent,
    mutationSuppressed: facts.mutationSuppressed,
  };
}

const deny = (
  reasonCode: WriteSafetyPolicyReasonCode,
  reason: string,
  facts: DecisionFacts,
): WriteSafetyPolicyDecision => makeDecision('deny', reasonCode, reason, facts);

const scopeIsRelevant = (relevance: string): boolean => relevance !== 'none';

function createScopeChecks(
  invocation: WriteSafetyOperationInvocation,
  entry: WriteSafetyInventoryEntry,
  policy: ResolvedWriteSafetyPolicy,
): readonly ScopeCheck[] {
  return [
    {
      dimension: 'object type',
      relevance: entry.objectRelevance,
      value: invocation.objectType,
      denyValues: policy.denyObjectTypes,
      allowValues: policy.allowObjectTypes,
      matches: exactNormalizedMatch,
      deniedReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_DENIED',
      notAllowedReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
      requiredReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
    },
    {
      dimension: 'package',
      relevance: entry.packageRelevance,
      value: invocation.packageName,
      denyValues: policy.denyPackagePatterns,
      allowValues: policy.allowPackagePatterns,
      matches: matchesWriteSafetyPackagePattern,
      deniedReasonCode: 'WRITE_SAFETY_PACKAGE_DENIED',
      notAllowedReasonCode: 'WRITE_SAFETY_PACKAGE_NOT_ALLOWED',
      requiredReasonCode: 'WRITE_SAFETY_PACKAGE_REQUIRED',
    },
    {
      dimension: 'transport',
      relevance: entry.transportRelevance,
      value: invocation.transportRequest,
      denyValues: policy.denyTransports,
      allowValues: policy.allowTransports,
      matches: exactNormalizedMatch,
      deniedReasonCode: 'WRITE_SAFETY_TRANSPORT_DENIED',
      notAllowedReasonCode: 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
      requiredReasonCode: 'WRITE_SAFETY_TRANSPORT_REQUIRED',
    },
  ];
}

function evaluateExplicitDenyScopes(
  checks: readonly ScopeCheck[],
  facts: DecisionFacts,
): WriteSafetyPolicyDecision | undefined {
  for (const check of checks) {
    if (!scopeIsRelevant(check.relevance)) continue;
    if (
      check.denyValues.length > 0 &&
      (check.value === undefined || check.value.trim() === '')
    ) {
      return deny(
        check.requiredReasonCode,
        `The write-safety policy requires ${check.dimension} context before this mutation can be allowed.`,
        facts,
      );
    }
    if (check.value === undefined) continue;
    const value = normalizeSapIdentifier(check.value);
    if (check.denyValues.some((pattern) => check.matches(pattern, value))) {
      return deny(
        check.deniedReasonCode,
        `The ${check.dimension} is explicitly denied by write-safety policy.`,
        facts,
      );
    }
  }
  return undefined;
}

function evaluatePositiveAllowScopes(
  checks: readonly ScopeCheck[],
  facts: DecisionFacts,
): WriteSafetyPolicyDecision | undefined {
  for (const check of checks) {
    if (!scopeIsRelevant(check.relevance) || check.allowValues.length === 0) {
      continue;
    }
    if (check.value === undefined || check.value.trim() === '') {
      return deny(
        check.requiredReasonCode,
        `The write-safety policy requires ${check.dimension} context before this mutation can be allowed.`,
        facts,
      );
    }
    const value = normalizeSapIdentifier(check.value);
    if (!check.allowValues.some((pattern) => check.matches(pattern, value))) {
      return deny(
        check.notAllowedReasonCode,
        `The ${check.dimension} is outside the write-safety allow list.`,
        facts,
      );
    }
  }
  return undefined;
}

/**
 * Evaluate one invocation against the shared write-safety policy.
 *
 * This function is pure. It does not enforce the decision, authenticate the
 * operator, prove SAP permissions, perform I/O, or classify arbitrary dynamic
 * REST/plugin behavior beyond the inventory metadata.
 */
export function evaluateWriteSafetyPolicy(
  invocation: WriteSafetyOperationInvocation,
  policy: WriteSafetyPolicy = {},
): WriteSafetyPolicyDecision {
  const resolvedPolicy = resolveWriteSafetyPolicy(policy);
  const match = findExactInventoryMatch(invocation);

  if (!match) {
    const readShaped = hasPositiveReadShape(invocation);
    const facts: DecisionFacts = {
      effectiveRiskClasses: readShaped ? ['read'] : [],
      unknownOperation: true,
      inputDependent: false,
      mutationSuppressed: false,
    };
    if (resolvedPolicy.unknownOperations === 'deny' || !readShaped) {
      return deny(
        'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
        'The operation is not present in the write-safety inventory and is not allowed by the unknown-operation policy.',
        facts,
      );
    }
    return makeDecision(
      'allow',
      'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
      'The operation is uninventoryed but has a positive read-shaped name; this is not proof of read-only behavior.',
      facts,
    );
  }

  const inputEffects = deriveInputEffects(match.entry, invocation.input);
  const facts: DecisionFacts = {
    matchedEntry: match.entry,
    matchedBinding: match.binding,
    effectiveRiskClasses: inputEffects.riskClasses,
    unknownOperation: false,
    inputDependent: match.entry.inputDependent !== undefined,
    mutationSuppressed: inputEffects.mutationSuppressed,
  };

  const mutatingRiskClasses = inputEffects.riskClasses.filter(
    (riskClass) => riskClass !== 'read',
  );
  if (!inputEffects.mutationSuppressed && mutatingRiskClasses.length === 0) {
    return makeDecision(
      'allow',
      'WRITE_SAFETY_ALLOWED_READ',
      'The operation is read-only according to the write-safety inventory.',
      facts,
    );
  }
  if (inputEffects.mutationSuppressed) {
    return makeDecision(
      'allow',
      'WRITE_SAFETY_ALLOWED_READ',
      'Documented input flags suppress mutation for this invocation.',
      facts,
    );
  }

  if (resolvedPolicy.readOnly) {
    return deny(
      'WRITE_SAFETY_READ_ONLY_MODE',
      'Write-safety policy is in read-only mode.',
      facts,
    );
  }

  const scopeChecks = createScopeChecks(
    invocation,
    match.entry,
    resolvedPolicy,
  );
  const explicitScopeDeny = evaluateExplicitDenyScopes(scopeChecks, facts);
  if (explicitScopeDeny) return explicitScopeDeny;

  if (!resolvedPolicy.allowWrites) {
    return deny(
      'WRITE_SAFETY_WRITES_NOT_ENABLED',
      'Write operations require the general write opt-in.',
      facts,
    );
  }

  for (const control of RISK_CONTROLS) {
    if (
      inputEffects.riskClasses.includes(control.riskClass) &&
      !resolvedPolicy[control.policyKey]
    ) {
      return deny(
        control.reasonCode,
        `${control.label} operations are not enabled by write-safety policy.`,
        facts,
      );
    }
  }

  const positiveScopeDeny = evaluatePositiveAllowScopes(scopeChecks, facts);
  if (positiveScopeDeny) return positiveScopeDeny;

  return makeDecision(
    'allow',
    'WRITE_SAFETY_ALLOWED',
    'The operation is allowed by write-safety policy.',
    facts,
  );
}
