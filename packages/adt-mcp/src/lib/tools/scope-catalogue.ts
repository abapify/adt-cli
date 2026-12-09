/**
 * Server-enforced MCP operation classes.
 *
 * This catalogue is deliberately independent from transport authentication:
 * the HTTP sidecar supplies trusted access through `requestAccess`, while the
 * catalogue is the single source of truth for the operation a tool performs.
 */

import type { SafeExecutePolicy } from '../http/invocation.js';
import {
  isSafeExecuteOperationId,
  isSafeExecuteSurfaceForOperation,
  type SafeExecuteOperationId,
} from '../safe-execute-operations';

export type McpOperationClass = 'server' | 'read' | 'safe_execute' | 'write';

const destinationKeyPattern = /^[a-z][a-z0-9-]{1,62}$/u;

export function isMcpOperationClass(
  value: unknown,
): value is McpOperationClass {
  return (
    value === 'server' ||
    value === 'read' ||
    value === 'safe_execute' ||
    value === 'write'
  );
}

export function isMcpDestinationKey(value: unknown): value is string {
  return typeof value === 'string' && destinationKeyPattern.test(value);
}

export interface McpRequestAccess {
  /** Explicit trusted classes. `write` is never inferred from `read`. */
  classes: readonly McpOperationClass[];
  /** Explicit trusted destination keys. An empty list authorises no SAP I/O. */
  destinationKeys: readonly string[];
  /** A typed signed policy that removes ambient AI Review read authority. */
  frozenSource?: McpFrozenSourceAccess;
  /** Exact execution-scoped Scoped catalogue and dispatch policy. */
  scoped?: McpScopedAccess;
  /** Delegated-assistant read policy — binds tool calls to a signed thread/execution/system. */
  delegated?: McpDelegatedAccess;
}

export interface McpDelegatedAccess {
  readonly threadId: string;
  readonly executionId: string;
  readonly systemSid: string;
}

export interface McpScopedAccess {
  readonly tokenId: string;
  readonly principal: string;
  readonly correlationId: string;
  readonly scopeId: string;
  readonly executionId: string;
  readonly systemSid: string;
  readonly resourceKeys: readonly string[];
  readonly toolNames: readonly string[];
  readonly operationClass: 'read' | 'safe_execute';
  readonly maxToolCalls: number;
  readonly safeExecutePolicy?: SafeExecutePolicy;
  readonly authorizationId?: string;
  readonly authorizationToken?: string;
}

export interface McpFrozenSourceAccess {
  readonly systemSid: string;
  readonly sources: readonly {
    readonly canonicalKey: string;
    /** Immutable source component within the canonical review object. */
    readonly componentId: string;
    /** Opaque ADT capability; never accepted as a model/tool argument. */
    readonly sourceRef: string;
  }[];
  readonly maxSourceBytes: number;
}

type StaticToolScope = {
  operationClass: McpOperationClass;
};

type DynamicToolScope = {
  /** Every validated action and the operation class it requires. */
  actionClasses: Readonly<Record<string, McpOperationClass>>;
};

export type McpToolScope = StaticToolScope | DynamicToolScope;

const read = (names: readonly string[]): Record<string, StaticToolScope> =>
  Object.fromEntries(names.map((name) => [name, { operationClass: 'read' }]));

const safeExecute = (
  names: readonly string[],
): Record<string, StaticToolScope> =>
  Object.fromEntries(
    names.map((name) => [name, { operationClass: 'safe_execute' }]),
  );

const write = (names: readonly string[]): Record<string, StaticToolScope> =>
  Object.fromEntries(names.map((name) => [name, { operationClass: 'write' }]));

/**
 * Every registered MCP tool has one entry. A mixed-action tool resolves its
 * operation class from validated arguments; the default remains `write`.
 */
export const MCP_TOOL_SCOPE_CATALOGUE: Readonly<Record<string, McpToolScope>> =
  {
    ...read([
      'check_syntax',
      'discovery',
      'find_definition',
      'find_references',
      'gcts_get_repo',
      'gcts_list_branches',
      'gcts_list_repos',
      'gcts_log',
      'get_badi',
      'get_bdef',
      'get_callers_of',
      'get_callees_of',
      'get_cds_dcl',
      'get_cds_ddl',
      'get_completions',
      'get_context',
      'get_data_element',
      'get_domain',
      'get_features',
      'get_flp_tile',
      'get_function',
      'get_function_group',
      'get_git_types',
      'get_include',
      'get_installed_components',
      'get_object',
      'get_object_structure',
      'get_package',
      'get_short_dumps',
      'get_frozen_source',
      'get_source',
      'get_source_version',
      'get_srvb',
      'get_srvd',
      'get_structure',
      'get_table',
      'get_table_contents',
      'get_test_classes',
      'get_traces',
      'get_type_hierarchy',
      'git_export',
      'grep_objects',
      'grep_packages',
      'lint_abap',
      'list_certs',
      'list_flp_catalogs',
      'list_flp_groups',
      'list_flp_tiles',
      'list_package_objects',
      'list_pses',
      'list_source_versions',
      'lookup_user',
      'pretty_print',
      'run_query',
      'sap_connect',
      'sap_disconnect',
      'search_objects',
      'stat_package',
      'system_info',
      'cts_get_transport',
      'cts_list_transports',
      'cts_search_transports',
      'cts_transport_metadata',
      'cts_transport_objects',
      'cts_transport_source_manifest',
    ]),
    ...safeExecute(['atc_run', 'run_unit_tests']),
    ...write([
      'activate_object',
      'activate_package',
      'call_rfc',
      'changeset_add',
      'changeset_begin',
      'changeset_commit',
      'changeset_rollback',
      'checkin',
      'flow_checkout_tr',
      'flow_index_tr',
      'clone_object',
      'create_badi',
      'create_bdef',
      'create_function_group',
      'create_function_module',
      'create_object',
      'create_package',
      'create_srvb',
      'create_srvd',
      'cts_create_transport',
      'cts_create_task',
      'cts_delete_transport',
      'cts_reassign_transport',
      'cts_release_transport',
      'cts_update_transport',
      'delete_badi',
      'delete_bdef',
      'delete_cert',
      'delete_function_module',
      'delete_object',
      'delete_srvb',
      'delete_srvd',
      'gcts_checkout_branch',
      'gcts_clone_repo',
      'gcts_commit',
      'gcts_create_branch',
      'gcts_create_repo',
      'gcts_delete_branch',
      'gcts_delete_repo',
      'gcts_pull',
      'gcts_push',
      'gcts_switch_branch',
      'import_object',
      'import_package',
      'import_transport',
      'lock_object',
      'publish_service_binding',
      'run_abap',
      'unlock_object',
      'unpublish_srvb',
      'update_source',
      'upload_cert',
    ]),
    gcts_config: {
      actionClasses: {
        get: 'read',
        set: 'write',
        unset: 'write',
        list: 'read',
      },
    },
    sap_admin: {
      actionClasses: {
        // Session bind/release is transport control-plane lifecycle access,
        // consistently classified with sap_connect/sap_disconnect. The
        // write-safety inventory still truthfully records local-state mutation.
        connect: 'read',
        disconnect: 'read',
        system_info: 'read',
        discovery: 'read',
        flp_list_catalogs: 'read',
        flp_list_groups: 'read',
        flp_list_tiles: 'read',
        flp_get_tile: 'read',
        certificates_list_pses: 'read',
        certificates_list: 'read',
        certificates_upload: 'write',
        certificates_delete: 'write',
        rfc: 'write',
        gcts_list_repos: 'read',
        gcts_get_repo: 'read',
        gcts_list_branches: 'read',
        gcts_log: 'read',
        gcts_config_get: 'read',
        gcts_config_list: 'read',
        gcts_config_set: 'write',
        gcts_config_unset: 'write',
        gcts_create_branch: 'write',
        gcts_checkout_branch: 'write',
        gcts_switch_branch: 'write',
        gcts_create_repo: 'write',
        gcts_clone_repo: 'write',
        gcts_delete_repo: 'write',
        gcts_pull: 'write',
        gcts_commit: 'write',
        gcts_push: 'write',
        gcts_delete_branch: 'write',
      },
    },
    sap_read: {
      actionClasses: {
        source: 'read',
        object: 'read',
        object_structure: 'read',
        package_overview: 'read',
        system_info: 'read',
      },
    },
    sap_search: {
      actionClasses: {
        objects: 'read',
        object_source: 'read',
        packages: 'read',
      },
    },
    sap_navigate: {
      actionClasses: {
        definition: 'read',
        references: 'read',
        callers: 'read',
        callees: 'read',
        impact: 'read',
        type_hierarchy: 'read',
      },
    },
    sap_quality: {
      actionClasses: {
        syntax_check: 'read',
        lint: 'read',
        unit_tests: 'safe_execute',
        atc_run: 'safe_execute',
        lint_and_fix: 'read',
        list_rules: 'read',
      },
    },
    sap_activate: {
      actionClasses: {
        object: 'write',
        objects: 'write',
        package: 'write',
      },
    },
    sap_write: {
      actionClasses: {
        create_object_with_source: 'write',
        update_source: 'write',
        edit_method: 'write',
        delete_object: 'write',
        clone_object: 'write',
        // Both checkin facade phases remain conservatively write-class for
        // destination admission even when write-safety admits a dry run as
        // documented non-mutating behavior.
        checkin_dry_run: 'write',
        checkin_apply: 'write',
      },
    },
    sap_transport: {
      actionClasses: {
        inspect_current: 'read',
        list: 'read',
        inspect: 'read',
        objects: 'read',
        metadata: 'read',
        create_task: 'write',
        create_request_with_task: 'write',
        release: 'write',
        reassign: 'write',
        update: 'write',
        delete: 'write',
      },
    },
  };

/** Unknown or ambiguous operations fail closed as `write`. */
export function operationClassForMcpTool(
  name: string,
  arguments_: Record<string, unknown> = {},
): McpOperationClass {
  const entry = MCP_TOOL_SCOPE_CATALOGUE[name];
  if (!entry) return 'write';
  if ('actionClasses' in entry) {
    const action = arguments_.action;
    return typeof action === 'string'
      ? (entry.actionClasses[action] ?? 'write')
      : 'write';
  }
  return entry.operationClass;
}

/**
 * Dynamic-action declaration for a tool, if it has one. The declaration is
 * shared by dispatch and the destination-mode tools/list projection. Signed
 * safe-execute policy projections additionally use
 * safeExecuteOperationForSurfaceAction so a facade advertises only the exact
 * operation identity carried by the signed envelope.
 */
export function actionClassesForMcpTool(
  name: string,
): Readonly<Record<string, McpOperationClass>> | undefined {
  const entry = MCP_TOOL_SCOPE_CATALOGUE[name];
  return entry && 'actionClasses' in entry ? entry.actionClasses : undefined;
}

export function safeExecuteOperationForSurfaceAction(
  name: string,
  action?: unknown,
): SafeExecuteOperationId | undefined {
  if (isSafeExecuteOperationId(name)) return name;
  if (name !== 'sap_quality') return undefined;
  if (action === 'unit_tests') return 'run_unit_tests';
  return action === 'atc_run' ? 'atc_run' : undefined;
}

function hasSignedSafeExecuteSurface(
  name: string,
  scoped: McpScopedAccess,
): SafeExecuteOperationId | undefined {
  const policyOperation = scoped.safeExecutePolicy?.operationId;
  return scoped.operationClass === 'safe_execute' &&
    policyOperation &&
    isSafeExecuteOperationId(policyOperation) &&
    isSafeExecuteSurfaceForOperation(name, policyOperation)
    ? policyOperation
    : undefined;
}

function hasScopedSafeExecuteOperation(
  entry: McpToolScope,
  name: string,
  scoped: McpScopedAccess,
): boolean {
  const policyOperation = hasSignedSafeExecuteSurface(name, scoped);
  if (!policyOperation) return false;
  if (!('actionClasses' in entry)) {
    return (
      entry.operationClass === 'safe_execute' &&
      safeExecuteOperationForSurfaceAction(name) === policyOperation
    );
  }
  return Object.entries(entry.actionClasses).some(
    ([action, operationClass]) =>
      operationClass === 'safe_execute' &&
      safeExecuteOperationForSurfaceAction(name, action) === policyOperation,
  );
}

/** Registration fails when a newly added tool lacks an explicit catalogue row. */
export function assertMcpToolIsClassified(name: string): void {
  if (!MCP_TOOL_SCOPE_CATALOGUE[name]) {
    throw new Error(
      `MCP tool ${name} is missing an operation-class catalogue entry`,
    );
  }
}

export function isMcpToolAllowed(
  access: McpRequestAccess | undefined,
  name: string,
  arguments_: Record<string, unknown> = {},
): boolean {
  const classes = access?.classes;
  const scopedAnalysis =
    access?.scoped?.operationClass === 'safe_execute' &&
    (name === 'atc_run' || name === 'run_unit_tests');
  const classAllowed = Boolean(
    Array.isArray(classes) &&
    classes.every(isMcpOperationClass) &&
    (classes.includes(operationClassForMcpTool(name, arguments_)) ||
      (scopedAnalysis && classes.includes('safe_execute'))),
  );
  if (!classAllowed) return false;
  const scoped = access?.scoped;
  return (
    !scoped ||
    ((scoped.operationClass === operationClassForMcpTool(name, arguments_) ||
      ((name === 'atc_run' || name === 'run_unit_tests') &&
        scoped.operationClass === 'safe_execute')) &&
      scoped.toolNames.includes(name))
  );
}

function canonicalObjectKey(
  objectType: unknown,
  objectName: unknown,
): string | undefined {
  if (typeof objectType !== 'string' || typeof objectName !== 'string') {
    return undefined;
  }
  const type = objectType.trim().toUpperCase().split('/')[0];
  const key = `${type}:${objectName.trim().toUpperCase()}`;
  return /^[A-Z0-9_]{2,30}:[A-Z0-9_/$-]{1,128}$/u.test(key) ? key : undefined;
}

function sortedUnique(
  values: readonly string[],
): readonly string[] | undefined {
  if (new Set(values).size !== values.length) return undefined;
  return [...values].sort((left, right) => left.localeCompare(right));
}

function exactStringArrays(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

export interface NormalizedUnitTestOptions {
  readonly effectiveWithCoverage: boolean;
  readonly effectiveCoverageFormat: 'jacoco' | 'sonar-generic' | null;
}

/**
 * Canonicalises the accepted AUnit coverage spellings before policy
 * comparison. The legacy alias is accepted only for compatibility and can
 * never disagree with `withCoverage`.
 */
export function normalizeUnitTestOptions(
  arguments_: Record<string, unknown>,
): NormalizedUnitTestOptions | undefined {
  const withCoverage = arguments_.withCoverage;
  const coverage = arguments_.coverage;
  const coverageFormat = arguments_.coverageFormat;
  if (
    (withCoverage !== undefined && typeof withCoverage !== 'boolean') ||
    (coverage !== undefined && typeof coverage !== 'boolean') ||
    (coverageFormat !== undefined &&
      coverageFormat !== 'jacoco' &&
      coverageFormat !== 'sonar-generic')
  ) {
    return undefined;
  }
  if (
    withCoverage !== undefined &&
    coverage !== undefined &&
    withCoverage !== coverage
  ) {
    return undefined;
  }
  const effectiveWithCoverage =
    (coverage as boolean | undefined) ??
    (withCoverage as boolean | undefined) ??
    false;
  return {
    effectiveWithCoverage,
    effectiveCoverageFormat: effectiveWithCoverage
      ? ((coverageFormat as 'jacoco' | 'sonar-generic' | undefined) ?? 'jacoco')
      : null,
  };
}

function isScopedReadResourceAllowed(
  scoped: McpScopedAccess,
  name: string,
  arguments_: Record<string, unknown>,
): boolean {
  // Fail closed: a scoped read must not reach tools that take unbounded
  // resource identifiers (e.g. `cts_*` transport reads). The toolNames
  // contract whitelist already blocks them at parse time; this keeps the
  // dispatch layer equally strict if that whitelist ever widens.
  if (name !== 'get_object' && name !== 'get_object_structure') return false;
  if (scoped.resourceKeys.length === 0) return false;
  const key = canonicalObjectKey(arguments_.objectType, arguments_.objectName);
  return Boolean(key && scoped.resourceKeys.includes(key));
}

function validateAtcScope(
  policy: NonNullable<McpScopedAccess['safeExecutePolicy']> | undefined,
  scope: unknown,
):
  | {
      scopeRecord: Record<string, unknown>;
      maxObjects: number;
      maxVariants: number;
    }
  | undefined {
  if (
    policy?.operationId !== 'atc_run' ||
    policy.check !== 'atc' ||
    !scope ||
    typeof scope !== 'object' ||
    Array.isArray(scope)
  ) {
    return undefined;
  }
  const scopeRecord = scope as Record<string, unknown>;
  if (policy.maxVariants < 1) return undefined;
  if (scopeRecord.kind === 'package') {
    // A package selector would expand only after SAP I/O, too late to compare
    // every object with the signed scope. The credential issuer must materialise the expansion
    // into this tool's canonical `objects` scope before issuing the grant.
    return undefined;
  }
  if (scopeRecord.kind !== 'objects' || !Array.isArray(scopeRecord.objects)) {
    // Transport expansion has no corresponding signed count bound.
    return undefined;
  }
  return {
    scopeRecord,
    maxObjects: policy.maxObjects,
    maxVariants: policy.maxVariants,
  };
}

function collectAtcObjectKeys(
  objects: unknown,
): { keys: string[]; hasPackageReference: boolean } | undefined {
  if (!Array.isArray(objects)) return undefined;
  const keys: string[] = [];
  let hasPackageReference = false;
  for (const object of objects) {
    if (!object || typeof object !== 'object' || Array.isArray(object)) {
      return undefined;
    }
    const record = object as Record<string, unknown>;
    const key = canonicalObjectKey(record.objectType, record.objectName);
    if (!key) return undefined;
    if (key.startsWith('DEVC:')) hasPackageReference = true;
    keys.push(key);
  }
  return { keys, hasPackageReference };
}

function isScopedAtcResourceAllowed(
  scoped: McpScopedAccess,
  arguments_: Record<string, unknown>,
): boolean {
  const validated = validateAtcScope(
    scoped.safeExecutePolicy,
    arguments_.scope,
  );
  if (!validated) return false;

  const collected = collectAtcObjectKeys(validated.scopeRecord.objects);
  if (!collected) return false;

  if (collected.hasPackageReference) {
    // A package object reference expands server-side into members that are not
    // represented by the signed exact object keys. Container grants therefore
    // fail closed even when the package key itself was signed.
    return false;
  }

  const sortedKeys = sortedUnique(collected.keys);
  return Boolean(
    sortedKeys &&
    sortedKeys.length <= validated.maxObjects &&
    exactStringArrays(scoped.resourceKeys, sortedKeys),
  );
}

function unitTestOptionsMatchPolicy(
  policy: Extract<SafeExecutePolicy, { operationId: 'run_unit_tests' }>,
  normalized: NormalizedUnitTestOptions,
): boolean {
  if (policy.check === 'aunit') {
    return (
      normalized.effectiveWithCoverage === false &&
      normalized.effectiveCoverageFormat === null &&
      policy.effectiveWithCoverage === false &&
      policy.effectiveCoverageFormat === null
    );
  }
  return (
    normalized.effectiveWithCoverage === true &&
    normalized.effectiveCoverageFormat === policy.effectiveCoverageFormat &&
    policy.effectiveWithCoverage === true
  );
}

function isScopedUnitTestResourceAllowed(
  scoped: McpScopedAccess,
  arguments_: Record<string, unknown>,
): boolean {
  const policy = scoped.safeExecutePolicy;
  const key = canonicalObjectKey(arguments_.objectType, arguments_.objectName);
  const normalized = normalizeUnitTestOptions(arguments_);
  if (
    policy?.operationId !== 'run_unit_tests' ||
    !key ||
    !normalized ||
    policy.maxObjects < 1 ||
    !exactStringArrays(scoped.resourceKeys, [key])
  ) {
    return false;
  }
  return unitTestOptionsMatchPolicy(policy, normalized);
}

function isScopedQualityResourceAllowed(
  scoped: McpScopedAccess,
  arguments_: Record<string, unknown>,
): boolean {
  if (
    arguments_.action === 'unit_tests' &&
    scoped.safeExecutePolicy?.operationId === 'run_unit_tests'
  ) {
    return isScopedUnitTestResourceAllowed(scoped, arguments_);
  }
  return (
    arguments_.action === 'atc_run' &&
    scoped.safeExecutePolicy?.operationId === 'atc_run' &&
    isScopedAtcResourceAllowed(scoped, arguments_)
  );
}

/**
 * Applies a signed resource constraint after the ordinary class check. A
 * frozen AI Review has no ambient read authority: it can ask only for an exact
 * canonical object component through the capability-mediated source tool.
 */
export function isMcpToolResourceAllowed(
  access: McpRequestAccess | undefined,
  name: string,
  arguments_: Record<string, unknown> = {},
): boolean {
  const scoped = access?.scoped;
  if (scoped) {
    if (scoped.operationClass === 'read') {
      return isScopedReadResourceAllowed(scoped, name, arguments_);
    }
    if (name === 'atc_run') {
      return isScopedAtcResourceAllowed(scoped, arguments_);
    }
    if (name === 'run_unit_tests') {
      return isScopedUnitTestResourceAllowed(scoped, arguments_);
    }
    if (name === 'sap_quality') {
      return isScopedQualityResourceAllowed(scoped, arguments_);
    }
    return false;
  }
  const frozenSource = access?.frozenSource;
  if (!frozenSource) return name !== 'get_frozen_source';
  if (name !== 'get_frozen_source') return false;
  const canonicalKey = arguments_.canonicalKey;
  const componentId = arguments_.componentId;
  return Boolean(
    typeof canonicalKey === 'string' &&
    typeof componentId === 'string' &&
    frozenSource.sources.some(
      (source) =>
        source.canonicalKey === canonicalKey &&
        source.componentId === componentId,
    ),
  );
}

/** Missing or untrusted destination keys fail closed before SAP state exists. */
export function isMcpDestinationAllowed(
  access: McpRequestAccess | undefined,
  destination: unknown,
): boolean {
  const destinationKeys = access?.destinationKeys;
  return Boolean(
    isMcpDestinationKey(destination) &&
    Array.isArray(destinationKeys) &&
    destinationKeys.every(isMcpDestinationKey) &&
    destinationKeys.includes(destination),
  );
}

/**
 * Whether a tool has at least one action permitted to this request. This is
 * intentionally separate from dispatch: mixed-action tools remain listed
 * when a read action is available, while each concrete call is still checked
 * through `isMcpToolAllowed`.
 */
export function isMcpToolListed(
  access: McpRequestAccess | undefined,
  name: string,
): boolean {
  const entry = MCP_TOOL_SCOPE_CATALOGUE[name];
  if (!entry || !isUsableAccess(access)) return false;
  if (access.frozenSource) return name === 'get_frozen_source';
  if (access.scoped) {
    return isScopedToolListed(entry, name, access.scoped, access.classes);
  }
  if (name === 'get_frozen_source') return false;
  const classes =
    'actionClasses' in entry
      ? Object.values(entry.actionClasses)
      : [entry.operationClass];
  return classes.some((operationClass) =>
    access.classes.includes(operationClass),
  );
}

/** Structural sanity check before the access record may drive listing. */
function isUsableAccess(
  access: McpRequestAccess | undefined,
): access is McpRequestAccess {
  return (
    !!access &&
    Array.isArray(access.classes) &&
    access.classes.every(isMcpOperationClass) &&
    Array.isArray(access.destinationKeys) &&
    access.destinationKeys.length > 0 &&
    access.destinationKeys.every(isMcpDestinationKey)
  );
}

function isScopedToolListed(
  entry: McpToolScope,
  name: string,
  scoped: McpScopedAccess,
  classes: readonly McpOperationClass[],
): boolean {
  const operationClass =
    'actionClasses' in entry ? undefined : entry.operationClass;
  if (
    operationClass !== scoped.operationClass &&
    !(
      (name === 'atc_run' || name === 'run_unit_tests') &&
      scoped.operationClass === 'safe_execute' &&
      classes.includes('safe_execute')
    ) &&
    !hasScopedSafeExecuteOperation(entry, name, scoped)
  ) {
    return false;
  }
  if (!scoped.toolNames.includes(name)) return false;
  if (operationClass === 'read' && scoped.resourceKeys.length === 0) {
    return false;
  }
  return true;
}
