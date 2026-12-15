/**
 * MCP invocation adapter and registration wrapper for shared write-safety
 * policy enforcement.
 */

import { randomUUID } from 'node:crypto';
import type {
  McpServer,
  RegisteredTool,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import {
  ControlPlaneEffectiveAuthorityDenialError,
  createWriteSafetyRuntimeScope,
  evaluateWriteSafetyActionDenial,
  evaluateWriteSafetyInvocationsWithAudit,
  findWriteSafetyBinding,
  recordWriteSafetyAuditDecision,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  WriteSafetyAuditError,
  WriteSafetyEffectiveTransportDenialError,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
  type WriteSafetyAuditRuntimeContext,
  type WriteSafetyAuditSink,
  type WriteSafetyDenyActionMatcher,
  type WriteSafetyEffectiveInvocationEnforcer,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicy,
  type WriteSafetyPolicyDecision,
  type WriteSafetyRiskClass,
} from '@abapify/adt-services';
import { operationClassForMcpTool } from './scope-catalogue';
import {
  parseWriteSafetyDenyActionMatchers,
  projectWriteSafetyDeniedToolListEntriesWithMatchers,
  projectWriteSafetyDeniedToolListEntry,
} from './write-safety-projection';
import type {
  McpToolCallAdmissionHook,
  McpToolCallAdmissionInput,
} from './tool-admission';
import { canonicalizeHyperfocusedInvocation } from './hyperfocused-actions';

type ToolHandler = (...handlerArgs: unknown[]) => unknown;

type ToolArguments = Readonly<Record<string, unknown>>;

type McpToolExtra = { sessionId?: string };

export interface McpWriteSafetyIdentity {
  readonly principal: string;
  readonly agentId?: string;
}

export interface McpWriteSafetyAuditOptions {
  readonly sink?: WriteSafetyAuditSink;
  readonly requestIdentity?: (
    extra: McpToolExtra,
  ) => McpWriteSafetyIdentity | undefined;
}

export type McpEffectiveInvocationEnforcersHook = (
  input: McpToolCallAdmissionInput,
) => readonly WriteSafetyEffectiveInvocationEnforcer[] | undefined;

/** Per-invocation composition hooks that must share invocation-scoped state. */
export interface McpWriteSafetyInvocationHooks {
  readonly afterWriteSafety?: McpToolCallAdmissionHook;
  readonly effectiveInvocationEnforcers?: McpEffectiveInvocationEnforcersHook;
}

/** Backward-compatible composition seams around write-safety admission. */
export interface McpWriteSafetyCompositionOptions {
  /**
   * Creates hooks once for an admitted invocation. Use this when separate
   * post-admission and effective-transport checks must bind the same
   * invocation-scoped evidence; it takes precedence over the corresponding
   * top-level hook for that invocation.
   */
  readonly invocationHooks?: (
    input: McpToolCallAdmissionInput,
  ) => McpWriteSafetyInvocationHooks;
  /**
   * Runs inside registered tool dispatch before write-safety audit runtime
   * creation or policy evaluation. A defined result is terminal; undefined
   * continues normal write-safety admission.
   */
  readonly beforeWriteSafety?: McpToolCallAdmissionHook;
  /**
   * Runs after write-safety evaluation/audit admits the invocation and before
   * downstream runtime context activation or handler dispatch. A defined
   * result is terminal; undefined continues normal dispatch.
   */
  readonly afterWriteSafety?: McpToolCallAdmissionHook;
  /**
   * Additional conjunctive enforcement re-evaluated when the shared ADT
   * transport reveals the effective correlation before mutation dispatch.
   */
  readonly effectiveInvocationEnforcers?: McpEffectiveInvocationEnforcersHook;
}

interface WriteSafetyHandlerOptions extends McpWriteSafetyCompositionOptions {
  readonly policy: WriteSafetyPolicy;
  readonly auditOptions: McpWriteSafetyAuditOptions;
}

interface McpSurfaceEvaluation {
  readonly invocations: readonly WriteSafetyOperationInvocation[];
  readonly decision?: WriteSafetyPolicyDecision;
}

type InvocationObjectContext = Partial<
  Pick<
    WriteSafetyOperationInvocation,
    'objectType' | 'objectName' | 'packageName' | 'transportRequest'
  >
>;

type ExactContextSpec = {
  readonly objectType?: string;
  readonly objectTypeArg?: string;
  readonly objectNameArg?: string;
  readonly packageNameArg?: string;
  readonly transportArgs?: readonly string[];
};

/**
 * Exact argument bindings for tools whose public names do not use the generic
 * objectName/objectType/packageName/transport fields. This table is policy
 * evidence, not a heuristic classifier.
 */
const EXACT_CONTEXT_SPECS: Readonly<Record<string, ExactContextSpec>> = {
  activate_package: {
    objectNameArg: 'packageName',
    packageNameArg: 'packageName',
  },
  changeset_add: { transportArgs: ['transport'] },
  checkin: { transportArgs: ['transport'] },
  clone_object: {
    objectTypeArg: 'sourceObjectType',
    objectNameArg: 'targetObjectName',
    packageNameArg: 'targetPackage',
    transportArgs: ['transport'],
  },
  create_badi: {
    objectType: 'ENHO',
    objectNameArg: 'badiName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  create_bdef: {
    objectType: 'BDEF',
    objectNameArg: 'bdefName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  create_function_group: {
    objectType: 'FUGR',
    objectNameArg: 'groupName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  create_function_module: {
    objectType: 'FUNC',
    objectNameArg: 'functionName',
    transportArgs: ['transport'],
  },
  create_package: {
    objectType: 'DEVC',
    objectNameArg: 'packageName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  create_srvb: {
    objectType: 'SRVB',
    objectNameArg: 'srvbName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  create_srvd: {
    objectType: 'SRVD',
    objectNameArg: 'srvdName',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  cts_create_task: { transportArgs: ['transport'] },
  cts_delete_transport: { transportArgs: ['transport'] },
  cts_reassign_transport: { transportArgs: ['transportNumber'] },
  cts_release_transport: { transportArgs: ['transport'] },
  cts_update_transport: { transportArgs: ['transportNumber'] },
  delete_badi: {
    objectType: 'ENHO',
    objectNameArg: 'badiName',
    transportArgs: ['transport'],
  },
  delete_bdef: {
    objectType: 'BDEF',
    objectNameArg: 'bdefName',
    transportArgs: ['transport'],
  },
  delete_function_module: {
    objectType: 'FUNC',
    objectNameArg: 'functionName',
    transportArgs: ['transport'],
  },
  delete_srvb: {
    objectType: 'SRVB',
    objectNameArg: 'srvbName',
    transportArgs: ['transport'],
  },
  delete_srvd: {
    objectType: 'SRVD',
    objectNameArg: 'srvdName',
    transportArgs: ['transport'],
  },
  flow_checkout_tr: { transportArgs: ['transport', 'transportNumber'] },
  flow_index_tr: { transportArgs: ['transport', 'transportNumber'] },
  gcts_checkout_branch: { transportArgs: ['corrnr'] },
  gcts_clone_repo: { transportArgs: ['corrnr'] },
  gcts_commit: { transportArgs: ['corrnr'] },
  gcts_config: { transportArgs: ['corrnr'] },
  gcts_create_branch: { transportArgs: ['corrnr'] },
  gcts_create_repo: { transportArgs: ['corrnr'] },
  gcts_delete_branch: { transportArgs: [] },
  gcts_delete_repo: { transportArgs: ['corrnr'] },
  gcts_pull: { transportArgs: ['corrnr'] },
  gcts_push: { transportArgs: [] },
  gcts_switch_branch: { transportArgs: ['corrnr'] },
  import_package: {},
  import_transport: { transportArgs: ['transportNumber'] },
  publish_service_binding: {
    objectType: 'SRVB',
    objectNameArg: 'bindingName',
    transportArgs: ['transport'],
  },
  run_abap: {
    objectType: 'CLAS',
    objectNameArg: 'className',
    packageNameArg: 'packageName',
    transportArgs: ['transport'],
  },
  unpublish_srvb: {
    objectType: 'SRVB',
    objectNameArg: 'srvbName',
  },
};

/** Mixed-action tools whose argument is a canonical inventory action. */
const INVENTORY_ACTION_ARGS: Readonly<Record<string, string>> = {
  gcts_config: 'action',
  sap_admin: 'action',
  sap_read: 'action',
  sap_search: 'action',
  sap_navigate: 'action',
  sap_quality: 'action',
  sap_activate: 'action',
  sap_write: 'action',
  sap_transport: 'action',
};

/**
 * Session bind/release is MCP transport control-plane infrastructure required
 * for read-only HTTP operation and cleanup. It is not a repository write;
 * changeset lifecycle remains write-gated because it exists only to batch
 * mutations.
 */
const MCP_TRANSPORT_CONTROL_TOOLS = new Set(['sap_connect', 'sap_disconnect']);

/**
 * Operations whose implementation resolves object types through the shared
 * runtime normalization (`type.toUpperCase().split('/')[0]`). Policy must
 * evaluate the type that the implementation will actually resolve.
 */
const RUNTIME_NORMALIZED_TYPE_OPERATIONS = new Set([
  'activate_object',
  'sap_activate',
  'clone_object',
  'update_source',
  'sap_write',
  'delete_object',
  'import_object',
  'run_unit_tests',
  'sap_quality',
]);

const GENERIC_TRANSPORT_ARGS = [
  'transport',
  'transportNumber',
  'transportRequest',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stringArgument(
  args: ToolArguments,
  key: string | undefined,
): string | undefined {
  if (!key) return undefined;
  const value = args[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function firstStringArgument(
  args: ToolArguments,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = stringArgument(args, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

function canonicalMcpWriteSafetyInput(
  inputOperation: string,
  inputArgs: ToolArguments,
): { operation: string; args: ToolArguments } {
  const canonical = canonicalizeHyperfocusedInvocation(
    inputOperation,
    inputArgs,
  );
  return {
    operation: canonical.operation,
    args: canonical.args as ToolArguments,
  };
}

function isAtcRunInvocation(operation: string, args: ToolArguments): boolean {
  return (
    operation === 'atc_run' ||
    (operation === 'sap_quality' && args.action === 'atc_run')
  );
}

function nestedScopeContext(args: ToolArguments): InvocationObjectContext {
  const scope = args.scope;
  if (!isRecord(scope)) return {};
  if (scope.kind === 'package') {
    return {
      packageName:
        typeof scope.packageName === 'string' ? scope.packageName : undefined,
    };
  }
  if (scope.kind === 'transport_request') {
    return {
      transportRequest:
        typeof scope.trkorr === 'string' ? scope.trkorr : undefined,
    };
  }
  if (scope.kind !== 'objects' || !Array.isArray(scope.objects)) return {};
  const [object] = scope.objects;
  if (scope.objects.length !== 1 || !isRecord(object)) return {};
  return {
    objectType:
      typeof object.objectType === 'string' ? object.objectType : undefined,
    objectName:
      typeof object.objectName === 'string' ? object.objectName : undefined,
  };
}

function inputFlags(args: ToolArguments): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const key of [
    'activate',
    'dryRun',
    'releaseAll',
    'recursive',
  ] as const) {
    if (typeof args[key] === 'boolean') input[key] = args[key];
  }
  return input;
}

interface InputProjectionRule {
  readonly operation: string;
  readonly action?: string;
  readonly constants?: Record<string, unknown>;
  readonly stringKeys?: readonly string[];
  readonly omitKeys?: readonly string[];
  readonly includeKeepClass?: boolean;
}

const TRANSPORT_UPDATE_INPUT_KEYS = ['description', 'target', 'project'];

const INPUT_PROJECTION_RULES: readonly InputProjectionRule[] = [
  {
    // Certificate payloads are security-sensitive and intentionally absent.
    operation: 'upload_cert',
    stringKeys: ['context', 'applic'],
  },
  {
    operation: 'sap_admin',
    action: 'certificates_upload',
    stringKeys: ['context', 'applic'],
  },
  {
    operation: 'delete_cert',
    stringKeys: ['context', 'applic', 'certId'],
  },
  {
    operation: 'sap_admin',
    action: 'certificates_delete',
    stringKeys: ['context', 'applic', 'certId'],
  },
  {
    // gCTS repository ids, configuration keys, and especially configuration
    // values are ancillary-service invocation input, not repository policy
    // evidence. Values may be secrets. Facade validation rejects generic
    // control flags later, so none of them may surface as input evidence.
    operation: 'sap_admin',
    action: 'gcts_config_set',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_admin',
    action: 'gcts_config_unset',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // gCTS branch repository ids and branch names are ancillary-service
    // invocation input, not repository policy evidence. Facade validation
    // rejects generic control flags later, so none of them may surface as
    // input evidence first.
    operation: 'sap_admin',
    action: 'gcts_create_branch',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_admin',
    action: 'gcts_checkout_branch',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_admin',
    action: 'gcts_switch_branch',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // gCTS repository mutation input is ancillary-service invocation input.
    // In particular vcsToken is secret-sensitive and must never enter input
    // evidence. Generic control flags rejected later by facade validation are
    // omitted before they can become effective policy evidence.
    operation: 'sap_admin',
    action: 'gcts_create_repo',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_admin',
    action: 'gcts_clone_repo',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Repository-delete rid is ancillary-service invocation input. Generic
    // control flags rejected later by facade validation are omitted before
    // they can become effective policy evidence.
    operation: 'sap_admin',
    action: 'gcts_delete_repo',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_admin',
    action: 'gcts_pull',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'gcts_push',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'gcts_delete_branch',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Repository-push rid is ancillary-service invocation input. Generic
    // control flags rejected later by facade validation are omitted before
    // they can become effective policy evidence.
    operation: 'sap_admin',
    action: 'gcts_push',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Branch-delete rid/name are ancillary-service invocation input. Generic
    // control flags rejected later by facade validation are omitted before
    // they can become effective policy evidence.
    operation: 'sap_admin',
    action: 'gcts_delete_branch',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Commit message/description are metadata rather than input evidence, and
    // generic control flags rejected later by facade validation are omitted
    // before they can become effective policy evidence.
    operation: 'sap_admin',
    action: 'gcts_commit',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // RFC payload and module names are security-sensitive invocation detail,
    // not policy object evidence. Facade RFC input evidence is intentionally
    // empty; even irrelevant generic control flags are omitted because facade
    // validation rejects them later and they must not become effective policy
    // evidence.
    operation: 'sap_admin',
    action: 'rfc',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_write',
    action: 'create_object_with_source',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Facade deletion rejects every control flag as irrelevant input, so
    // those flags must never surface as effective input evidence.
    operation: 'sap_write',
    action: 'delete_object',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    // Facade clone rejects every control flag as irrelevant input, so those
    // flags must never surface as effective input evidence.
    operation: 'sap_write',
    action: 'clone_object',
    omitKeys: ['activate', 'dryRun', 'releaseAll', 'recursive'],
  },
  {
    operation: 'sap_write',
    action: 'checkin_dry_run',
    constants: { dryRun: true },
  },
  {
    operation: 'sap_write',
    action: 'checkin_apply',
    constants: { dryRun: false },
  },
  {
    operation: 'sap_transport',
    action: 'reassign',
    stringKeys: ['newOwner'],
  },
  {
    operation: 'sap_transport',
    action: 'update',
    stringKeys: TRANSPORT_UPDATE_INPUT_KEYS,
  },
  { operation: 'run_abap', includeKeepClass: true },
  {
    operation: 'cts_reassign_transport',
    stringKeys: ['targetUser'],
  },
  {
    operation: 'cts_update_transport',
    stringKeys: TRANSPORT_UPDATE_INPUT_KEYS,
  },
];

function inputProjectionRuleMatches(
  rule: InputProjectionRule,
  operation: string,
  args: ToolArguments,
): boolean {
  if (rule.operation !== operation) return false;
  return rule.action === undefined || rule.action === args.action;
}

function copyStringInputArguments(
  input: Record<string, unknown>,
  args: ToolArguments,
  keys: readonly string[] = [],
): void {
  for (const key of keys) {
    if (typeof args[key] === 'string') input[key] = args[key];
  }
}

function projectInputFlags(
  operation: string,
  args: ToolArguments,
  input: Record<string, unknown>,
): void {
  for (const rule of INPUT_PROJECTION_RULES) {
    if (!inputProjectionRuleMatches(rule, operation, args)) continue;
    for (const key of rule.omitKeys ?? []) delete input[key];
    Object.assign(input, rule.constants ?? {});
    copyStringInputArguments(input, args, rule.stringKeys);
    if (rule.includeKeepClass) {
      // The runtime default is cleanup-enabled (`keepClass=false`), so an
      // absent flag must still expose the conditional deletion capability.
      input.keepClass = args.keepClass === true;
    }
  }
}

function writeSafetyInputFlags(
  operation: string,
  args: ToolArguments,
): Record<string, unknown> {
  const input = inputFlags(args);
  projectInputFlags(operation, args, input);
  return input;
}

/** Input values fixed by the exact operation/action itself, excluding caller-overridable defaults. */
export function writeSafetyFixedInputForMcpTool(
  operation: string,
  args: ToolArguments,
): Readonly<Record<string, unknown>> | undefined {
  const input: Record<string, unknown> = {};
  for (const rule of INPUT_PROJECTION_RULES) {
    if (!inputProjectionRuleMatches(rule, operation, args)) continue;
    Object.assign(input, rule.constants ?? {});
  }
  return Object.keys(input).length === 0 ? undefined : Object.freeze(input);
}

function activationSelectorUse(
  operation: string,
  args: ToolArguments,
): {
  objectSelectorIsOperationInput: boolean;
  packageSelectorIsOperationInput: boolean;
} {
  const activationAction =
    operation === 'sap_activate' ? stringArgument(args, 'action') : undefined;
  return {
    objectSelectorIsOperationInput:
      operation !== 'sap_activate' || activationAction === 'object',
    packageSelectorIsOperationInput:
      operation !== 'sap_activate' || activationAction === 'package',
  };
}

function normalizedRuntimeObjectType(
  objectType: string | undefined,
): string | undefined {
  return objectType?.trim().toUpperCase().split('/')[0];
}

function exactPackageContext(
  operation: string,
  args: ToolArguments,
  spec: ExactContextSpec,
  nested: InvocationObjectContext,
): string | undefined {
  const mapped =
    stringArgument(args, spec.packageNameArg) ??
    nested.packageName ??
    stringArgument(args, 'packageName');

  // `rootPackage` is only the checkout root, not proof of the package assigned
  // by the deserialized source layout.
  if (operation === 'checkin') return undefined;
  // With `corrnr`, gCTS commits the transport regardless of `devc`; without
  // it the runtime target is `devc ?? rid`.
  if (operation === 'gcts_commit') {
    return stringArgument(args, 'corrnr')
      ? undefined
      : (stringArgument(args, 'devc') ?? stringArgument(args, 'rid'));
  }
  // Recursive package imports include descendant packages unknown before the
  // SAP read, so the root package is evidence only for explicit non-recursive
  // mode.
  if (operation === 'import_package') {
    return args.recursive === false ? mapped : undefined;
  }
  return mapped;
}

function invocationObjectType(
  operation: string,
  args: ToolArguments,
  spec: ExactContextSpec,
  nested: InvocationObjectContext,
): string | undefined {
  const rawObjectType =
    spec.objectType ??
    stringArgument(args, spec.objectTypeArg) ??
    nested.objectType ??
    stringArgument(args, 'objectType');
  return RUNTIME_NORMALIZED_TYPE_OPERATIONS.has(operation)
    ? normalizedRuntimeObjectType(rawObjectType)
    : rawObjectType;
}

function invocationObjectName(
  args: ToolArguments,
  spec: ExactContextSpec,
  nested: InvocationObjectContext,
): string | undefined {
  return (
    stringArgument(args, spec.objectNameArg) ??
    nested.objectName ??
    stringArgument(args, 'objectName')
  );
}

function invocationTransportRequest(
  args: ToolArguments,
  spec: ExactContextSpec,
  nested: InvocationObjectContext,
): string | undefined {
  return (
    nested.transportRequest ??
    firstStringArgument(args, spec.transportArgs ?? GENERIC_TRANSPORT_ARGS)
  );
}

interface InvocationOverrideContext {
  readonly operation: string;
  readonly args: ToolArguments;
  readonly nested: InvocationObjectContext;
  readonly invocation: WriteSafetyOperationInvocation;
}

const FINE_GRAINED_GCTS_ANCILLARY_OPERATIONS = new Set([
  'gcts_push',
  'gcts_delete_branch',
]);

function fineGrainedGctsAncillaryInvocationOverride({
  operation,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (!FINE_GRAINED_GCTS_ANCILLARY_OPERATIONS.has(operation)) {
    return undefined;
  }
  // Fine-grained gCTS push/branch-delete take only rid (and branch name) as
  // ancillary-service invocation input. Even malformed extra fields rejected
  // by the tool schema later are never object/package/transport evidence.
  return {
    ...invocation,
    objectType: undefined,
    objectName: undefined,
    packageName: undefined,
    transportRequest: undefined,
  };
}

function sapWriteInvocationOverride({
  operation,
  args,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (operation === 'sap_write' && args.action === 'clone_object') {
    // Facade clone has no generic objectName/objectType/packageName input.
    // Its exact policy evidence is the clone-specific target object plus the
    // runtime-normalized source type and target package. Qualified source
    // aliases are additionally evaluated by runtimeTypeInvocations below.
    return {
      ...invocation,
      objectType: normalizedRuntimeObjectType(
        stringArgument(args, 'sourceObjectType'),
      ),
      objectName: stringArgument(args, 'targetObjectName'),
      packageName: stringArgument(args, 'targetPackage'),
    };
  }
  if (
    operation === 'sap_write' &&
    (args.action === 'checkin_dry_run' || args.action === 'checkin_apply')
  ) {
    // Checkin target packages/objects are derived from serialized source, so
    // irrelevant source-write union fields are never policy evidence. The
    // optional transport remains exact user input evidence.
    return {
      ...invocation,
      objectType: undefined,
      objectName: undefined,
      packageName: undefined,
    };
  }
  return undefined;
}

const SAP_ADMIN_GCTS_ANCILLARY_MUTATION_ACTIONS = new Set([
  'gcts_config_set',
  'gcts_config_unset',
  'gcts_create_branch',
  'gcts_checkout_branch',
  'gcts_switch_branch',
  'gcts_create_repo',
  'gcts_clone_repo',
  'gcts_delete_repo',
  'gcts_pull',
  'gcts_push',
  'gcts_delete_branch',
]);

function sapAdminGctsCommitInvocationOverride({
  operation,
  args,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (operation !== 'sap_admin' || args.action !== 'gcts_commit') {
    return undefined;
  }
  // Facade commit preserves exact fine-grained policy evidence: corrnr is the
  // exact transport selector; without corrnr the runtime package target is
  // devc ?? rid. With corrnr there is no package evidence even if irrelevant
  // facade fields are present. Commit metadata and rejected generic fields are
  // never policy evidence.
  const corrnr = stringArgument(args, 'corrnr');
  return {
    ...invocation,
    objectType: undefined,
    objectName: undefined,
    packageName: corrnr
      ? undefined
      : (stringArgument(args, 'devc') ?? stringArgument(args, 'rid')),
    transportRequest: corrnr,
  };
}

function sapAdminGctsMutationInvocationOverride({
  operation,
  args,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (
    operation !== 'sap_admin' ||
    typeof args.action !== 'string' ||
    !SAP_ADMIN_GCTS_ANCILLARY_MUTATION_ACTIONS.has(args.action)
  ) {
    return undefined;
  }
  // Facade gCTS mutation input is ancillary-service invocation input only.
  // rid/config keys/values/branch names/repository URLs/tokens are never object, package, or
  // transport selectors, and invalid generic facade fields rejected later
  // must not become effective policy evidence first.
  return {
    ...invocation,
    objectType: undefined,
    objectName: undefined,
    packageName: undefined,
    transportRequest: undefined,
  };
}

function sapTransportInvocationOverride({
  operation,
  args,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (
    operation !== 'sap_transport' ||
    (args.action !== 'list' &&
      args.action !== 'inspect_current' &&
      args.action !== 'create_request_with_task')
  ) {
    return undefined;
  }
  // Server-generated transports cannot be policy evidence before dispatch;
  // likewise irrelevant object/package union fields are never evidence for
  // these transport-facade actions.
  return {
    ...invocation,
    objectType: undefined,
    objectName: undefined,
    packageName: undefined,
    transportRequest: undefined,
  };
}

function atcRunInvocationOverride({
  operation,
  args,
  nested,
  invocation,
}: InvocationOverrideContext): WriteSafetyOperationInvocation | undefined {
  if (!isAtcRunInvocation(operation, args)) return undefined;
  // ATC's canonical nested scope is the only admissible target evidence.
  // Irrelevant facade union fields must never substitute for a missing or
  // intentionally non-singular nested scope.
  return {
    ...invocation,
    objectType: nested.objectType,
    objectName: nested.objectName,
    packageName: nested.packageName,
    transportRequest: nested.transportRequest,
  };
}

function exactInvocationOverride(
  context: InvocationOverrideContext,
): WriteSafetyOperationInvocation | undefined {
  return (
    fineGrainedGctsAncillaryInvocationOverride(context) ??
    sapWriteInvocationOverride(context) ??
    sapAdminGctsCommitInvocationOverride(context) ??
    sapAdminGctsMutationInvocationOverride(context) ??
    sapTransportInvocationOverride(context) ??
    atcRunInvocationOverride(context)
  );
}

/**
 * Build the transport-neutral invocation. Only exact known argument names are
 * copied; multi-object selectors remain absent rather than being reduced to a
 * misleading first object.
 */
export function mcpWriteSafetyInvocation(
  operation: string,
  args: ToolArguments,
): WriteSafetyOperationInvocation {
  const spec = EXACT_CONTEXT_SPECS[operation] ?? {};
  const nested = isAtcRunInvocation(operation, args)
    ? nestedScopeContext(args)
    : {};
  const actionArg = INVENTORY_ACTION_ARGS[operation];
  const objectType = invocationObjectType(operation, args, spec, nested);
  const input = writeSafetyInputFlags(operation, args);
  const { objectSelectorIsOperationInput, packageSelectorIsOperationInput } =
    activationSelectorUse(operation, args);
  const invocation: WriteSafetyOperationInvocation = {
    surface: 'mcp',
    operation,
    ...(actionArg ? { action: stringArgument(args, actionArg) } : {}),
    objectType: objectSelectorIsOperationInput ? objectType : undefined,
    objectName: objectSelectorIsOperationInput
      ? invocationObjectName(args, spec, nested)
      : undefined,
    packageName: packageSelectorIsOperationInput
      ? exactPackageContext(operation, args, spec, nested)
      : undefined,
    transportRequest: invocationTransportRequest(args, spec, nested),
    input,
  };
  return (
    exactInvocationOverride({ operation, args, nested, invocation }) ??
    invocation
  );
}

function activationObjectTypeInvocations(
  base: WriteSafetyOperationInvocation,
  objectType: string | undefined,
  objectName: string | undefined,
): WriteSafetyOperationInvocation[] {
  const normalizedObjectType = normalizedRuntimeObjectType(objectType);
  if (objectType && normalizedObjectType !== objectType) {
    return [
      { ...base, objectType, objectName },
      { ...base, objectType: normalizedObjectType, objectName },
    ];
  }
  return [{ ...base, objectType, objectName }];
}

function batchActivationInvocations(
  args: ToolArguments,
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  if (!Array.isArray(args.objects) || args.objects.length === 0) {
    return runtimeTypeInvocations(args, base);
  }
  return args.objects.flatMap((object) => {
    if (!isRecord(object)) {
      return [{ ...base, objectType: undefined, objectName: undefined }];
    }
    return activationObjectTypeInvocations(
      base,
      stringArgument(object, 'objectType'),
      stringArgument(object, 'objectName'),
    );
  });
}

function runtimeTypeInvocations(
  args: ToolArguments,
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  const rawType =
    stringArgument(args, 'sourceObjectType') ??
    stringArgument(args, 'objectType');
  if (!rawType || rawType === base.objectType) return [base];
  // Evaluate both spellings fail-closed: the canonical base type describes the
  // mutation the runtime performs, while the exact qualified input still lets
  // operators explicitly deny a qualified alias.
  return [{ ...base, objectType: rawType }, base];
}

function atcObjectTypeInvocations(
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  const objectType = base.objectType;
  if (!objectType) return [base];
  const normalizedObjectType = normalizedRuntimeObjectType(objectType);
  if (!normalizedObjectType || normalizedObjectType === objectType) {
    return [base];
  }
  // ATC nested input may use qualified type hints such as CLAS/OO, while the
  // runtime resolver normalizes them to their base type. Evaluate both so a
  // deny on either the exact input spelling or the runtime type cannot be
  // bypassed.
  return [
    { ...base, objectType },
    { ...base, objectType: normalizedObjectType },
  ];
}

function atcRunScopedInvocations(
  args: ToolArguments,
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  const scope = args.scope;
  if (
    !isRecord(scope) ||
    scope.kind !== 'objects' ||
    !Array.isArray(scope.objects) ||
    scope.objects.length === 0
  ) {
    return atcObjectTypeInvocations(base);
  }
  return scope.objects.flatMap((object) => {
    if (!isRecord(object)) {
      return [{ ...base, objectType: undefined, objectName: undefined }];
    }
    return atcObjectTypeInvocations({
      ...base,
      objectType: stringArgument(object, 'objectType'),
      objectName: stringArgument(object, 'objectName'),
    });
  });
}

function multiTransportInvocations(
  args: ToolArguments,
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  const invocationFor = (
    transport: unknown,
  ): WriteSafetyOperationInvocation => ({
    ...base,
    transportRequest:
      typeof transport === 'string' && transport.trim() !== ''
        ? transport.trim()
        : undefined,
  });

  if (Array.isArray(args.transports)) {
    return args.transports.length === 0
      ? [base]
      : args.transports.map(invocationFor);
  }

  const transportNumber = stringArgument(args, 'transportNumber');
  if (!transportNumber) return [base];
  const members = transportNumber
    .split(',')
    .map((member) => member.trim())
    .filter((member) => member.length > 0);
  // A malformed-only comma string is still non-empty input evidence. Preserve
  // the base invocation instead of manufacturing either missing transport
  // context or an empty expansion that skips policy evaluation; the operation
  // implementation remains responsible for rejecting invalid input.
  if (members.length === 0) return [base];
  return members.map((transport) => ({
    ...base,
    transportRequest: transport,
  }));
}

function transportFacadeInvocations(
  args: ToolArguments,
  base: WriteSafetyOperationInvocation,
): readonly WriteSafetyOperationInvocation[] {
  if (args.action !== 'objects') return [base];
  const transports = [base.transportRequest];
  if (Array.isArray(args.alsoTransports)) {
    for (const transport of args.alsoTransports) {
      if (typeof transport === 'string' && transport.trim() !== '') {
        transports.push(transport.trim());
      }
    }
  }
  return [...new Set(transports)].map((transport) => ({
    ...base,
    transportRequest: transport,
  }));
}

function writeSafetyInvocations(
  operation: string,
  args: ToolArguments,
): readonly WriteSafetyOperationInvocation[] {
  const base = mcpWriteSafetyInvocation(operation, args);
  if (isAtcRunInvocation(operation, args)) {
    return atcRunScopedInvocations(args, base);
  }
  if (operation === 'sap_transport') {
    return transportFacadeInvocations(args, base);
  }
  if (
    operation === 'activate_object' ||
    (operation === 'sap_activate' && args.action === 'objects')
  ) {
    return batchActivationInvocations(args, base);
  }
  if (RUNTIME_NORMALIZED_TYPE_OPERATIONS.has(operation)) {
    return runtimeTypeInvocations(args, base);
  }
  if (
    operation === 'flow_checkout_tr' ||
    operation === 'flow_index_tr' ||
    operation === 'import_transport'
  ) {
    return multiTransportInvocations(args, base);
  }
  return [base];
}

/**
 * Derive exact canonical write-safety invocations for an MCP call, including
 * hyperfocused facade canonicalization. This is a read-only adapter helper for
 * additional narrowing enforcement layers; it does not evaluate policy itself.
 */
export function writeSafetyInvocationsForMcpTool(
  operation: string,
  args: Readonly<Record<string, unknown>>,
): readonly WriteSafetyOperationInvocation[] {
  const canonical = canonicalMcpWriteSafetyInput(operation, args);
  return writeSafetyInvocations(canonical.operation, canonical.args);
}

/**
 * Truthfully derive audit principal metadata. A trusted transport identity
 * wins; otherwise a caller-supplied connection username is labeled only as a
 * connection username. Missing or failed identity derivation remains omitted.
 */
function connectionUsernameEstablishesClient(
  operation: string,
  args: ToolArguments,
  extra: McpToolExtra,
): boolean {
  // In HTTP session mode most tools resolve the cached `sap_connect` client
  // and silently ignore per-tool username/password arguments. Because this
  // admission hook runs before session resolution, conservatively record only
  // stateless calls and exact connect operations rather than mislabeling input
  // that the cached session may ignore.
  if (typeof args.destination === 'string' && args.destination.trim() !== '') {
    return false;
  }
  return (
    extra.sessionId === undefined ||
    operation === 'sap_connect' ||
    (operation === 'sap_admin' && args.action === 'connect')
  );
}

function mcpWriteSafetyAuditPrincipal(
  operation: string,
  args: ToolArguments,
  extra: McpToolExtra,
  options: McpWriteSafetyAuditOptions,
): WriteSafetyAuditRuntimeContext['principal'] {
  try {
    const identity = options.requestIdentity?.(extra);
    if (identity?.principal && identity.principal !== 'unknown') {
      return {
        kind: 'trusted-transport',
        id: identity.principal,
        ...(identity.agentId ? { agentId: identity.agentId } : {}),
      };
    }
  } catch {
    // Failed trusted identity derivation must not fall back to invented identity.
  }

  const username = args.username;
  if (
    typeof username === 'string' &&
    username.trim() !== '' &&
    connectionUsernameEstablishesClient(operation, args, extra)
  ) {
    return { kind: 'connection-username', id: username };
  }
  return undefined;
}

function createMcpAuditRuntime(
  operation: string,
  args: ToolArguments,
  extra: McpToolExtra,
  options: McpWriteSafetyAuditOptions,
): WriteSafetyAuditRuntimeContext {
  const principal = mcpWriteSafetyAuditPrincipal(
    operation,
    args,
    extra,
    options,
  );
  return {
    correlationId: randomUUID(),
    ...(options.sink ? { sink: options.sink } : {}),
    ...(principal ? { principal } : {}),
  };
}

function bypassInitialMcpEvaluation(
  operation: string,
  args: ToolArguments,
): boolean {
  if (MCP_TRANSPORT_CONTROL_TOOLS.has(operation)) return true;
  // Facade session lifecycle aliases are the same transport control-plane
  // infrastructure. This intentionally is not a whole-tool sap_admin bypass:
  // reads, unknown actions, and future mutating actions evaluate normally.
  return (
    operation === 'sap_admin' &&
    (args.action === 'connect' || args.action === 'disconnect')
  );
}

/**
 * The transport-control carveout exempts lifecycle operations from denial,
 * not from audit evidence. Build the bounded allow decision explicitly from
 * the truthful local-state inventory binding instead of evaluating it as an
 * ordinary write (which the read-only-safe posture would deny).
 */
function transportControlAuditDecision(
  invocation: WriteSafetyOperationInvocation,
): WriteSafetyPolicyDecision {
  const action =
    typeof invocation.action === 'string' ? invocation.action : undefined;
  const entry = findWriteSafetyBinding(
    invocation.surface,
    invocation.operation,
    action,
  );
  const binding = entry?.surfaceBindings.find(
    (candidate) =>
      candidate.surface === invocation.surface &&
      candidate.operation === invocation.operation &&
      candidate.action === action,
  );
  const effectiveRiskClasses: readonly WriteSafetyRiskClass[] = entry
    ? [
        ...new Set<WriteSafetyRiskClass>([
          entry.riskClass,
          ...(binding?.additionalRiskClasses ?? []),
        ]),
      ]
    : ['write'];
  return {
    decision: 'allow',
    reasonCode: 'WRITE_SAFETY_ALLOWED',
    reason:
      'MCP transport-control session lifecycle is admitted as control-plane infrastructure.',
    policyVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    ...(entry ? { matchedEntry: entry } : {}),
    ...(binding ? { matchedBinding: binding } : {}),
    effectiveRiskClasses,
    unknownOperation: entry === undefined,
    inputDependent: entry?.inputDependent !== undefined,
    mutationSuppressed: false,
  };
}

function auditTransportControlBypass(
  invocations: readonly WriteSafetyOperationInvocation[],
  audit?: WriteSafetyAuditRuntimeContext,
): void {
  const invocation = invocations[0];
  if (!invocation) return;
  recordWriteSafetyAuditDecision({
    invocation,
    decision: transportControlAuditDecision(invocation),
    evaluationPoint: 'surface',
    ...(audit ? { audit } : {}),
  });
}

interface McpWriteSafetyEvaluationOptions {
  /** Evaluate only input fixed by the exact operation/action; exclude caller-overridable defaults. */
  readonly fixedInputOnly?: boolean;
}

function fixedInputInvocations(
  invocations: readonly WriteSafetyOperationInvocation[],
  fixedInput: Readonly<Record<string, unknown>> | undefined,
): readonly WriteSafetyOperationInvocation[] {
  return invocations.map((invocation) => {
    const rewritten: WriteSafetyOperationInvocation & {
      input?: Readonly<Record<string, unknown>>;
    } = { ...invocation };
    delete rewritten.input;
    return fixedInput === undefined
      ? rewritten
      : { ...rewritten, input: fixedInput };
  });
}

/**
 * Evaluate the exact inventoried operation. Sparse uninventoryed reads use
 * the MCP scope catalogue as trusted surface-specific read evidence, but still
 * flow through shared evaluation so unknown/ambiguous allows are audited.
 * Strict unknown mode intentionally denies those uninventoryed reads as well.
 */
function evaluateMcpWriteSafetyDetailed(input: {
  readonly inputOperation: string;
  readonly inputArgs: ToolArguments;
  readonly policy: WriteSafetyPolicy;
  readonly audit?: WriteSafetyAuditRuntimeContext;
  readonly evaluationOptions?: McpWriteSafetyEvaluationOptions;
}): McpSurfaceEvaluation {
  const { inputOperation, inputArgs, policy, audit, evaluationOptions } = input;
  const { operation, args } = canonicalMcpWriteSafetyInput(
    inputOperation,
    inputArgs,
  );
  const invocations = evaluationOptions?.fixedInputOnly
    ? fixedInputInvocations(
        writeSafetyInvocations(operation, args),
        writeSafetyFixedInputForMcpTool(operation, args),
      )
    : writeSafetyInvocations(operation, args);
  for (const invocation of invocations) {
    const actionDenial = evaluateWriteSafetyActionDenial(invocation, policy);
    if (!actionDenial) continue;
    recordWriteSafetyAuditDecision({
      invocation,
      decision: actionDenial,
      evaluationPoint: 'surface',
      ...(audit ? { audit } : {}),
    });
    return { invocations, decision: actionDenial };
  }

  if (bypassInitialMcpEvaluation(operation, args)) {
    auditTransportControlBypass(invocations, audit);
    return { invocations };
  }

  const outcome = evaluateWriteSafetyInvocationsWithAudit({
    invocations,
    policy,
    evaluationPoint: 'surface',
    evaluationOptions: {
      positiveReadShape: operationClassForMcpTool(operation, args) === 'read',
    },
    ...(audit ? { audit } : {}),
  });
  return {
    invocations,
    decision: outcome.denial?.decision ?? outcome.first?.decision,
  };
}

export function evaluateMcpWriteSafety(
  operation: string,
  args: ToolArguments,
  policy: WriteSafetyPolicy,
  evaluationOptions?: McpWriteSafetyEvaluationOptions,
): WriteSafetyPolicyDecision | undefined {
  return evaluateMcpWriteSafetyDetailed({
    inputOperation: operation,
    inputArgs: args,
    policy,
    evaluationOptions,
  }).decision;
}

export function writeSafetyDenialResult(
  operation: string,
  decision: WriteSafetyPolicyDecision,
): {
  isError: true;
  content: [{ type: 'text'; text: string }];
} {
  const remediation =
    decision.reasonCode === 'WRITE_SAFETY_ACTION_DENIED'
      ? 'Remove or correct the configured write-safety denyActions rule only when this operation or action is intended.'
      : 'Enable the documented MCP write opt-in and any applicable risk gates only when this mutation is intended.';
  const payload = {
    error: {
      code: decision.reasonCode,
      message: `Write-safety policy denied MCP tool '${operation}'. ${decision.reason} ${remediation}`,
    },
    writeSafety: {
      decision: decision.decision,
      reasonCode: decision.reasonCode,
      reason: decision.reason,
      policyVersion: decision.policyVersion,
      operation,
      inventoryEntryId: decision.matchedEntry?.id,
      effectiveRiskClasses: decision.effectiveRiskClasses,
      unknownOperation: decision.unknownOperation,
      inputDependent: decision.inputDependent,
      mutationSuppressed: decision.mutationSuppressed,
    },
  };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

export function writeSafetyInterception(
  operation: string,
  args: ToolArguments,
  policy: WriteSafetyPolicy,
):
  | {
      isError: true;
      content: [{ type: 'text'; text: string }];
    }
  | undefined {
  const canonical = canonicalMcpWriteSafetyInput(operation, args);
  const decision = evaluateMcpWriteSafety(
    canonical.operation,
    canonical.args,
    policy,
  );
  return decision?.decision === 'deny'
    ? writeSafetyDenialResult(canonical.operation, decision)
    : undefined;
}

/** Bounded MCP result for fail-closed audit write failures. */
export function writeSafetyAuditFailureResult(error: unknown):
  | {
      isError: true;
      content: [{ type: 'text'; text: string }];
    }
  | undefined {
  if (!(error instanceof WriteSafetyAuditError)) return undefined;
  const payload = {
    error: {
      code: 'WRITE_SAFETY_AUDIT_FAILED',
      message: error.message,
    },
  };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

/** Convert a post-discovery transport denial into the standard bounded MCP shape. */
export function writeSafetyEffectiveDenialResult(error: unknown):
  | {
      isError: true;
      content: [{ type: 'text'; text: string }];
    }
  | undefined {
  const auditFailure = writeSafetyAuditFailureResult(error);
  if (auditFailure) return auditFailure;
  if (error instanceof ControlPlaneEffectiveAuthorityDenialError) {
    const payload = {
      error: {
        code: 'CONTROL_PLANE_AUTHORITY_DENIED',
        message: `Control-plane authority denied MCP operation '${error.operation}' before mutation dispatch (${error.reasonCode}).`,
      },
      controlPlane: {
        decision: 'deny',
        reasonCode: error.reasonCode,
      },
    };
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    };
  }
  if (!(error instanceof WriteSafetyEffectiveTransportDenialError)) {
    return undefined;
  }
  return writeSafetyDenialResult(error.operation, error.decision);
}

/**
 * Activate exact invocation metadata for downstream effective-correlation
 * enforcement. This carries evaluator input and bounded audit metadata only;
 * it does not expose or copy credentials, source content, or mutation bodies.
 */
export function activateMcpWriteSafetyRuntimeContext(
  operation: string,
  args: ToolArguments,
  policy: WriteSafetyPolicy,
  runtime?: {
    invocations?: readonly WriteSafetyOperationInvocation[];
    audit?: WriteSafetyAuditRuntimeContext;
    effectiveInvocationEnforcers?: readonly WriteSafetyEffectiveInvocationEnforcer[];
  },
): void {
  const canonical = canonicalMcpWriteSafetyInput(operation, args);
  setCurrentWriteSafetyRuntimeContext({
    policy,
    invocations:
      runtime?.invocations ??
      writeSafetyInvocations(canonical.operation, canonical.args),
    ...(runtime?.audit ? { audit: runtime.audit } : {}),
    ...(runtime?.effectiveInvocationEnforcers
      ? {
          effectiveInvocationEnforcers: runtime.effectiveInvocationEnforcers,
        }
      : {}),
  });
}

/**
 * Interception variant used by destination/scoped execution, whose wrapper
 * owns one async scope around admission and the eventual tool handler.
 */
export function writeSafetyInterceptionWithRuntimeContext(
  operation: string,
  args: ToolArguments,
  policy: WriteSafetyPolicy,
  auditOptions: McpWriteSafetyAuditOptions = {},
  extra: McpToolExtra = {},
  composition: {
    readonly effectiveInvocationEnforcers?: McpEffectiveInvocationEnforcersHook;
  } = {},
):
  | {
      isError: true;
      content: [{ type: 'text'; text: string }];
    }
  | undefined {
  const canonical = canonicalMcpWriteSafetyInput(operation, args);
  const audit = createMcpAuditRuntime(
    canonical.operation,
    canonical.args,
    extra,
    auditOptions,
  );
  let evaluation: McpSurfaceEvaluation;
  try {
    evaluation = evaluateMcpWriteSafetyDetailed({
      inputOperation: canonical.operation,
      inputArgs: canonical.args,
      policy,
      audit,
    });
  } catch (error) {
    const auditFailure = writeSafetyAuditFailureResult(error);
    if (auditFailure) return auditFailure;
    throw error;
  }
  if (evaluation.decision?.decision === 'deny') {
    return writeSafetyDenialResult(canonical.operation, evaluation.decision);
  }
  activateMcpWriteSafetyRuntimeContext(
    canonical.operation,
    canonical.args,
    policy,
    {
      invocations: evaluation.invocations,
      audit,
      ...(composition.effectiveInvocationEnforcers
        ? {
            effectiveInvocationEnforcers:
              composition.effectiveInvocationEnforcers({
                name: operation,
                toolArguments: args,
                extra,
              }),
          }
        : {}),
    },
  );
  return undefined;
}

function parseToolArguments(value: unknown): ToolArguments {
  return isRecord(value) ? value : {};
}

export type WriteSafetyToolListEntry = {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly inputSchema: Record<string, unknown>;
  readonly annotations?: RegisteredTool['annotations'];
  readonly execution?: RegisteredTool['execution'];
  readonly _meta?: Record<string, unknown>;
  readonly outputSchema?: Record<string, unknown>;
};

type WriteSafetyToolListState = {
  readonly tools: Map<string, RegisteredTool>;
  readonly denyActions: string[];
  projectionInstalled: boolean;
};

const writeSafetyToolListStates = new WeakMap<
  McpServer,
  WriteSafetyToolListState
>();

function writeSafetyToolListState(
  server: McpServer,
  policy: WriteSafetyPolicy,
): WriteSafetyToolListState {
  const configuredRules = (policy.denyActions ?? []).map((rule) => rule.trim());
  if (writeSafetyToolListStates.has(server)) {
    throw new Error(
      'Write-safety MCP server wrappers must not be nested or repeated',
    );
  }
  const state: WriteSafetyToolListState = {
    tools: new Map<string, RegisteredTool>(),
    denyActions: [...configuredRules],
    projectionInstalled: false,
  };
  writeSafetyToolListStates.set(server, state);
  return state;
}

function objectJsonSchema(
  schema: RegisteredTool['inputSchema'],
  pipeStrategy: 'input' | 'output',
): Record<string, unknown> | undefined {
  const objectSchema = normalizeObjectSchema(schema);
  return objectSchema
    ? (toJsonSchemaCompat(objectSchema, {
        strictUnions: true,
        pipeStrategy,
      }) as Record<string, unknown>)
    : undefined;
}

function serializeRegisteredToolListEntry(
  name: string,
  tool: RegisteredTool,
): WriteSafetyToolListEntry {
  const inputSchema = objectJsonSchema(tool.inputSchema, 'input') ?? {
    type: 'object',
    properties: {},
  };
  const outputSchema = objectJsonSchema(tool.outputSchema, 'output');
  return {
    name,
    title: tool.title,
    description: tool.description,
    inputSchema,
    annotations: tool.annotations,
    execution: tool.execution,
    _meta: tool._meta,
    ...(outputSchema ? { outputSchema } : {}),
  };
}

function trackRegisteredTool(
  state: WriteSafetyToolListState,
  name: string,
  registeredTool: RegisteredTool | undefined,
): void {
  // Minimal registration test doubles may return void. Production MCP servers
  // always return RegisteredTool; untracked doubles use the tracked fallback.
  if (!registeredTool) return;
  state.tools.set(name, registeredTool);
}

type SdkRegisteredToolInventory = {
  readonly _registeredTools?: Record<string, RegisteredTool>;
};

/**
 * Mirror the SDK's default list serialization. The SDK exposes no public
 * read-side tool inventory, but direct registerTools composition may share a
 * server with embedding-owned tools registered outside this wrapper. Reading
 * the live inventory preserves those tools instead of replacing discovery
 * with only the ADT subset. Exact object identity limits deny projection to
 * tools registered through this wrapper, so same-named embedding-owned tools
 * remain outside both enforcement and discovery pruning. The tracked inventory
 * remains a fallback for minimal registration test doubles.
 */
function projectSdkSerializedToolListEntries(
  server: McpServer,
  state: WriteSafetyToolListState,
  matchers: readonly WriteSafetyDenyActionMatcher[],
): WriteSafetyToolListEntry[] | undefined {
  const registeredTools = (server as unknown as SdkRegisteredToolInventory)
    ._registeredTools;
  if (!registeredTools || typeof registeredTools !== 'object') return undefined;
  return Object.entries(registeredTools).flatMap(([name, tool]) => {
    if (!tool.enabled) return [];
    const entry = serializeRegisteredToolListEntry(name, tool);
    if (state.tools.get(name) !== tool) return [entry];
    const projected = projectWriteSafetyDeniedToolListEntry(entry, matchers);
    return projected ? [projected] : [];
  });
}

function trackedSerializedToolListEntries(
  state: WriteSafetyToolListState,
): WriteSafetyToolListEntry[] {
  return Array.from(state.tools.entries())
    .filter(([, registeredTool]) => registeredTool.enabled)
    .map(([name, registeredTool]) =>
      serializeRegisteredToolListEntry(name, registeredTool),
    );
}

/**
 * Install the non-authoritative deny-action discovery view after tools have
 * been registered through writeSafetyServer. The install order is explicit:
 * the wrapper must first observe registrations; this function then replaces
 * only the list handler while the authoritative SDK registry and direct-call
 * validation/enforcement path remain intact. An empty deny list intentionally
 * leaves the SDK's original list handler untouched.
 */
export interface WriteSafetyToolListProjectionOptions {
  /**
   * Additional non-authoritative narrowing projection applied after static
   * write-safety deny projection. It receives transport context only and must
   * never add/reorder entries or mutate registered handlers.
   */
  readonly dynamicProjectEntries?: (
    entries: readonly WriteSafetyToolListEntry[],
    extra: McpToolExtra,
  ) => readonly WriteSafetyToolListEntry[];
}

export function installWriteSafetyToolListProjection(
  server: McpServer,
  options: WriteSafetyToolListProjectionOptions = {},
): void {
  const state = writeSafetyToolListStates.get(server);
  if (!state) {
    throw new Error('Write-safety MCP tool inventory is not initialized');
  }
  if (state.projectionInstalled) return;
  if (state.denyActions.length === 0 && !options.dynamicProjectEntries) return;
  const denyMatchers = parseWriteSafetyDenyActionMatchers([
    ...state.denyActions,
  ]);
  state.projectionInstalled = true;
  server.server.setRequestHandler(ListToolsRequestSchema, (_request, extra) => {
    const staticallyProjected =
      projectSdkSerializedToolListEntries(server, state, denyMatchers) ??
      projectWriteSafetyDeniedToolListEntriesWithMatchers(
        trackedSerializedToolListEntries(state),
        denyMatchers,
      );
    return {
      tools: [
        ...(options.dynamicProjectEntries?.(staticallyProjected, {
          sessionId: extra.sessionId,
        }) ?? staticallyProjected),
      ],
    };
  });
}

function normalizeToolArgs(args: readonly unknown[]): {
  name: string;
  handler: unknown;
} {
  const name = args[0];
  if (typeof name !== 'string') {
    throw new TypeError('MCP tools must declare a string name');
  }
  const handler = args.at(-1);
  if (typeof handler !== 'function') {
    throw new TypeError(`MCP tool ${name} must declare a handler`);
  }
  return { name, handler };
}

function parseToolExtra(value: unknown): McpToolExtra {
  return isRecord(value) ? (value as McpToolExtra) : {};
}

function wrapHandler(
  name: string,
  handler: ToolHandler,
  options: WriteSafetyHandlerOptions,
): ToolHandler {
  return async (...handlerArgs: unknown[]) =>
    runWithWriteSafetyRuntimeScope(
      createWriteSafetyRuntimeScope(),
      async () => {
        const toolArguments = parseToolArguments(handlerArgs[0]);
        const extra = parseToolExtra(handlerArgs[1]);
        const beforeWriteSafetyResult = await options.beforeWriteSafety?.({
          name,
          toolArguments,
          extra,
        });
        if (beforeWriteSafetyResult !== undefined) {
          return beforeWriteSafetyResult;
        }
        const canonical = canonicalMcpWriteSafetyInput(name, toolArguments);
        const audit = createMcpAuditRuntime(
          canonical.operation,
          canonical.args,
          extra,
          options.auditOptions,
        );
        let evaluation: McpSurfaceEvaluation;
        try {
          evaluation = evaluateMcpWriteSafetyDetailed({
            inputOperation: canonical.operation,
            inputArgs: canonical.args,
            policy: options.policy,
            audit,
          });
        } catch (error) {
          const auditFailure = writeSafetyAuditFailureResult(error);
          if (auditFailure) return auditFailure;
          throw error;
        }
        if (evaluation.decision?.decision === 'deny') {
          return writeSafetyDenialResult(
            canonical.operation,
            evaluation.decision,
          );
        }
        const invocationHooks = options.invocationHooks?.({
          name,
          toolArguments,
          extra,
        });
        const afterWriteSafety =
          invocationHooks?.afterWriteSafety ?? options.afterWriteSafety;
        const effectiveInvocationEnforcers =
          invocationHooks?.effectiveInvocationEnforcers ??
          options.effectiveInvocationEnforcers;
        const afterWriteSafetyResult = await afterWriteSafety?.({
          name,
          toolArguments,
          extra,
        });
        if (afterWriteSafetyResult !== undefined) {
          return afterWriteSafetyResult;
        }
        activateMcpWriteSafetyRuntimeContext(
          canonical.operation,
          canonical.args,
          options.policy,
          {
            invocations: evaluation.invocations,
            audit,
            ...(effectiveInvocationEnforcers
              ? {
                  effectiveInvocationEnforcers: effectiveInvocationEnforcers({
                    name,
                    toolArguments,
                    extra,
                  }),
                }
              : {}),
          },
        );
        return await handler(...handlerArgs);
      },
    );
}

/**
 * Server view that applies write safety exactly once to every tool registered
 * through `server.tool` or `server.registerTool`, independent of stdio/HTTP
 * and destination wrapping.
 *
 * This low-level composition primitive intentionally has no tool-surface
 * parameter. Active-surface `denyActions` validation belongs to supported
 * production boundaries (`createMcpServer`, direct `registerTools`, and HTTP
 * listener startup) or to an embedder's explicit validation against its actual
 * registry; do not invent a synthetic surface here.
 */
export function writeSafetyServer(
  server: McpServer,
  policy: WriteSafetyPolicy,
  auditOptions: McpWriteSafetyAuditOptions = {},
  compositionOptions: McpWriteSafetyCompositionOptions = {},
): McpServer {
  const toolListState = writeSafetyToolListState(server, policy);
  const handlerOptions: WriteSafetyHandlerOptions = {
    ...compositionOptions,
    policy,
    auditOptions,
  };
  const proxy = new Proxy(server, {
    get(target, property, receiver) {
      if (property === 'connect') {
        return async (...args: unknown[]) => {
          // Registration is complete at the normal serving boundary. Installing
          // here also protects direct embeddings that compose writeSafetyServer
          // themselves instead of using registerTools/createMcpServer.
          installWriteSafetyToolListProjection(server);
          return await Reflect.apply(target.connect, target, args);
        };
      }
      if (property === 'tool') {
        return (...args: unknown[]): RegisteredTool => {
          const { name, handler } = normalizeToolArgs(args);
          const wrapped = [...args];
          wrapped[wrapped.length - 1] = wrapHandler(
            name,
            handler as ToolHandler,
            handlerOptions,
          );
          const registeredTool = Reflect.apply(
            target.tool,
            target,
            wrapped,
          ) as RegisteredTool;
          trackRegisteredTool(toolListState, name, registeredTool);
          return registeredTool;
        };
      }
      if (property === 'registerTool') {
        return (
          name: string,
          config: Record<string, unknown>,
          handler: ToolHandler,
        ): RegisteredTool => {
          const registeredTool = target.registerTool(
            name,
            config as never,
            wrapHandler(name, handler, handlerOptions) as never,
          );
          trackRegisteredTool(toolListState, name, registeredTool);
          return registeredTool;
        };
      }
      return Reflect.get(target, property, receiver);
    },
  }) as McpServer;
  // Explicit composition may pass either the original server or this wrapper to
  // the installer. Aliasing the same state also makes nested wrapper attempts
  // fail fast instead of silently forking policy/discovery behavior.
  writeSafetyToolListStates.set(proxy, toolListState);
  return proxy;
}
