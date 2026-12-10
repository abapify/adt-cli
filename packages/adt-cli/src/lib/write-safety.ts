/**
 * CLI write-safety invocation adapter and Commander enforcement boundary.
 *
 * The adapter deliberately copies only exact parsed command inputs. It does
 * not infer risk from URLs, prose, aggregate inventory object types, or plugin
 * implementation details beyond the bounded exact command families below.
 */

import { randomUUID } from 'node:crypto';
import { Command } from 'commander';
import { getObjectUri, getRegisteredTypes } from '@abapify/adk';
import {
  createJsonlWriteSafetyAuditSink,
  createWriteSafetyRuntimeScope,
  evaluateWriteSafetyInvocationsWithAudit,
  evaluateWriteSafetyPolicy,
  parseTransportNumbers,
  resolveWriteSafetyAuditLogPath,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicyDecision,
  type WriteSafetyPolicyReasonCode,
} from '@abapify/adt-services';
import { loadCliWriteSafetyPolicy } from './write-safety-config';
import { CHECKOUT_OBJECT_TYPE_COMMANDS } from './commands/checkout-object-types';

type CommandValues = Readonly<Record<string, unknown>>;

interface ParsedCommandInput {
  readonly operation: string;
  readonly args: CommandValues;
  readonly options: CommandValues;
}

const OBJECT_ROOT_TYPES: Readonly<Record<string, string>> = {
  class: 'CLAS',
  program: 'PROG',
  interface: 'INTF',
  include: 'INCL',
  domain: 'DOMA',
  dataelement: 'DTEL',
  table: 'TABL',
  structure: 'STRUCT',
  ddl: 'DDLS',
  dcl: 'DCLS',
  bdef: 'BDEF',
  badi: 'ENHO',
  srvd: 'SRVD',
  srvb: 'SRVB',
  package: 'DEVC',
};

const REGISTRY_SELECTED_TYPE_OPERATIONS = new Set([
  'source get',
  'source put',
  'lock',
  'unlock',
]);

const OPERATION_PREFIX_OBJECT_TYPES = [
  ['function group ', 'FUGR'],
  ['function module ', 'FUNC'],
] as const;

const TRANSPORT_OPTION_KEYS = [
  'transport',
  'transportNumber',
  'transportRequest',
  'corrnr',
] as const;

/** Types for which `changeset add` deterministically constructs an object URI. */
const CHANGESET_ADD_URI_TYPES = new Set([
  'PROG',
  'INCL',
  'CLAS',
  'INTF',
  'FUGR',
]);

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function firstString(
  values: CommandValues,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = stringValue(values[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** Canonical command path below the root `adt` command. */
export function cliCommandOperation(command: Command): string {
  const names: string[] = [];
  let current: Command | null = command;
  while (current) {
    if (current.parent) names.unshift(current.name());
    current = current.parent;
  }
  return names.join(' ');
}

function positionalArguments(command: Command): CommandValues {
  const values: Record<string, unknown> = {};
  command.registeredArguments.forEach((argument, index) => {
    values[argument.name()] = command.processedArgs[index];
  });
  return values;
}

function parsedCommandInput(command: Command): ParsedCommandInput {
  return {
    operation: cliCommandOperation(command),
    args: positionalArguments(command),
    options: command.opts() as CommandValues,
  };
}

function inventoryAction(input: ParsedCommandInput): string | undefined {
  if (input.operation === 'gcts config') {
    return (stringValue(input.args.action) ?? 'list').toLowerCase();
  }
  if (input.operation === 'cts tree config' && input.options.edit === true) {
    return 'edit';
  }
  return undefined;
}

function firstObjectNameInput(input: ParsedCommandInput): string | undefined {
  const direct = stringValue(input.args.objectName);
  if (direct) return direct;
  const objectNames = input.args.objectNames;
  if (Array.isArray(objectNames)) {
    return objectNames.find(
      (value): value is string => typeof value === 'string' && value !== '',
    );
  }
  return undefined;
}

/**
 * Resolve a type hint only when the command implementation can use it to
 * construct a deterministic object URI. Hints that fall through to search are
 * not exact object-type context and must remain absent so scoped policies fail
 * closed.
 */
function registrySelectedObjectType(
  input: ParsedCommandInput,
): string | undefined {
  const explicit = firstString(input.options, ['type']);
  if (!explicit) return undefined;
  const objectName = firstObjectNameInput(input);
  if (!objectName) return undefined;
  if (stringValue(input.options.uri)) return undefined;

  if (!getObjectUri(explicit, objectName)) return undefined;
  const normalized = explicit.trim().toUpperCase();

  // The ADK registry first honors exact qualified types and then falls back
  // to the main type. Reflect the type of the URI the command will use.
  if (getRegisteredTypes().includes(normalized)) return normalized;
  return normalized.split('/')[0];
}

function changesetAddObjectType(input: ParsedCommandInput): string | undefined {
  const explicit = firstString(input.options, ['objectType']);
  if (!explicit) return undefined;
  if (stringValue(input.options.objectUri)) return undefined;

  const runtimeType = explicit.trim().toUpperCase().split('/')[0];
  if (!runtimeType) return undefined;
  if (!CHANGESET_ADD_URI_TYPES.has(runtimeType)) return undefined;
  return runtimeType;
}

function checkoutObjectType(operation: string): string | undefined {
  if (!operation.startsWith('checkout ')) return undefined;
  const [, typeCommand] = operation.split(' ');
  return CHECKOUT_OBJECT_TYPE_COMMANDS[
    typeCommand as keyof typeof CHECKOUT_OBJECT_TYPE_COMMANDS
  ];
}

function prefixedObjectType(input: ParsedCommandInput): string | undefined {
  for (const [prefix, type] of OPERATION_PREFIX_OBJECT_TYPES) {
    if (input.operation.startsWith(prefix)) return type;
  }
  if (input.operation === 'abap run') return 'CLAS';
  if (!stringValue(input.options.class)) return undefined;
  if (input.operation === 'aunit') return 'CLAS';
  return undefined;
}

function objectType(input: ParsedCommandInput): string | undefined {
  if (REGISTRY_SELECTED_TYPE_OPERATIONS.has(input.operation)) {
    return registrySelectedObjectType(input);
  }
  if (input.operation === 'changeset add') {
    return changesetAddObjectType(input);
  }

  const checkoutType = checkoutObjectType(input.operation);
  if (checkoutType) return checkoutType;

  const prefixType = prefixedObjectType(input);
  if (prefixType) return prefixType;

  const [rootCommand] = input.operation.split(' ');
  return OBJECT_ROOT_TYPES[rootCommand];
}

function objectName(input: ParsedCommandInput): string | undefined {
  const optionName = firstString(input.options, ['objectName', 'class']);
  if (optionName) return optionName;
  return firstString(input.args, ['objectName', 'name', 'packageName']);
}

function packageCommandPackage(input: ParsedCommandInput): string | undefined {
  if (!input.operation.startsWith('package ')) return undefined;
  return firstString(input.args, ['name']);
}

function createCommandPackage(input: ParsedCommandInput): string | undefined {
  if (!input.operation.endsWith(' create')) return undefined;
  return stringValue(input.args.package);
}

function materializedPackage(input: ParsedCommandInput): string | undefined {
  const isPackageMaterialization =
    input.operation === 'import package' ||
    input.operation === 'checkout package';
  if (!isPackageMaterialization) return undefined;

  // Recursive package materialization can affect descendant packages. The
  // root package is exact only when subpackages are explicitly excluded.
  if (input.options.subPackages !== false) return undefined;
  return stringValue(input.args.packageName);
}

function gctsCommitPackage(input: ParsedCommandInput): string | undefined {
  if (input.operation !== 'gcts commit') return undefined;
  if (stringValue(input.options.corrnr)) return undefined;
  return stringValue(input.options.devc) ?? stringValue(input.args.rid);
}

// `abap run --package` is not exact package context: creation can recover a
// leftover class with the same name without proving its actual package.
function packageName(input: ParsedCommandInput): string | undefined {
  return (
    packageCommandPackage(input) ??
    createCommandPackage(input) ??
    materializedPackage(input) ??
    gctsCommitPackage(input)
  );
}

function transport(input: ParsedCommandInput): string | undefined {
  const optionTransport = firstString(input.options, TRANSPORT_OPTION_KEYS);
  if (optionTransport) return optionTransport;
  return firstString(input.args, ['transport', 'transports']);
}

function inputEffects(input: ParsedCommandInput): Record<string, unknown> {
  const effects: Record<string, unknown> = {};
  for (const key of [
    'activate',
    'dryRun',
    'keepClass',
    'releaseAll',
    'recursive',
  ] as const) {
    if (typeof input.options[key] === 'boolean') {
      effects[key] = input.options[key];
    }
  }
  return effects;
}

function baseCliWriteSafetyInvocation(
  input: ParsedCommandInput,
): WriteSafetyOperationInvocation {
  const action = inventoryAction(input);
  return {
    surface: 'cli',
    operation: input.operation,
    ...(action ? { action } : {}),
    objectType: objectType(input),
    objectName: objectName(input),
    packageName: packageName(input),
    transportRequest: transport(input),
    input: inputEffects(input),
  };
}

/**
 * Build one or more exact invocations. Comma-separated transport inputs are
 * evaluated individually when the runtime treats them as separate inputs.
 */
export function cliWriteSafetyInvocations(
  command: Command,
): readonly WriteSafetyOperationInvocation[] {
  const input = parsedCommandInput(command);
  const base = baseCliWriteSafetyInvocation(input);

  if (input.operation === 'import transport') {
    const transports = stringValue(input.args.transports);
    if (!transports) return [base];
    try {
      const transportNumbers = parseTransportNumbers(transports);
      return transportNumbers.map((transportNumber) => ({
        ...base,
        transportRequest: transportNumber,
      }));
    } catch {
      // Runtime normalization rejects an input with no transport member. Keep
      // policy evaluation fail-closed without inventing artificial members.
      return [{ ...base, transportRequest: undefined }];
    }
  }

  if (
    input.operation !== 'flow index tr' &&
    input.operation !== 'flow checkout tr'
  ) {
    return [base];
  }
  const transportInput = stringValue(input.args.transport);
  if (!transportInput) return [base];
  const transports = transportInput
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (transports.length === 0) {
    return [{ ...base, transportRequest: undefined }];
  }
  return transports.map((transportNumber) => ({
    ...base,
    transportRequest: transportNumber,
  }));
}

/** Evaluate every exact invocation and return the first denial, if any. */
export function evaluateCliWriteSafety(
  command: Command,
  policy: ResolvedWriteSafetyPolicy,
): WriteSafetyPolicyDecision | undefined {
  let firstDecision: WriteSafetyPolicyDecision | undefined;
  for (const invocation of cliWriteSafetyInvocations(command)) {
    const decision = evaluateWriteSafetyPolicy(invocation, policy);
    firstDecision ??= decision;
    if (decision.decision === 'deny') return decision;
  }
  return firstDecision;
}

export class CliWriteSafetyDenialError extends Error {
  override readonly name = 'CliWriteSafetyDenialError';
  readonly reported = true;

  constructor(
    readonly operation: string,
    readonly decision: WriteSafetyPolicyDecision,
    message: string,
  ) {
    super(message);
  }
}

export function isCliWriteSafetyDenialError(
  error: unknown,
): error is CliWriteSafetyDenialError {
  return error instanceof CliWriteSafetyDenialError;
}

const OBJECT_TYPE_SCOPE_REMEDIATION =
  'Review ADT_WRITE_SAFETY_ALLOW_OBJECT_TYPES and ADT_WRITE_SAFETY_DENY_OBJECT_TYPES for this exact object scope.';
const PACKAGE_SCOPE_REMEDIATION =
  'Review ADT_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS and ADT_WRITE_SAFETY_DENY_PACKAGE_PATTERNS for this exact package scope.';
const TRANSPORT_SCOPE_REMEDIATION =
  'Review ADT_WRITE_SAFETY_ALLOW_TRANSPORTS and ADT_WRITE_SAFETY_DENY_TRANSPORTS for this exact transport scope.';

const REMEDIATION_BY_REASON_CODE: Partial<
  Record<WriteSafetyPolicyReasonCode, string>
> = {
  WRITE_SAFETY_ACTION_DENIED:
    'Remove or correct the configured writeSafety.denyActions or ADT_WRITE_SAFETY_DENY_ACTIONS rule only when this operation or action is intended.',
  WRITE_SAFETY_READ_ONLY_MODE:
    'If this mutation is intended, explicitly clear ADT_WRITE_SAFETY_READ_ONLY and set ADT_WRITE_SAFETY_ALLOW_WRITES=1; applicable high-risk gates remain separate.',
  WRITE_SAFETY_WRITES_NOT_ENABLED:
    'Set ADT_WRITE_SAFETY_ALLOW_WRITES=1 only when ordinary write operations are intended.',
  WRITE_SAFETY_ACTIVATION_NOT_ENABLED:
    'Set ADT_WRITE_SAFETY_ALLOW_ACTIVATION=1 only when activation is intended.',
  WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED:
    'Set ADT_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION=1 only when transport mutation is intended.',
  WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED:
    'Set ADT_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE=1 only when deletion is intended.',
  WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED:
    'Set ADT_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS=1 only when external or dynamic side effects are intended.',
  WRITE_SAFETY_OBJECT_TYPE_DENIED: OBJECT_TYPE_SCOPE_REMEDIATION,
  WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED: OBJECT_TYPE_SCOPE_REMEDIATION,
  WRITE_SAFETY_OBJECT_TYPE_REQUIRED: OBJECT_TYPE_SCOPE_REMEDIATION,
  WRITE_SAFETY_PACKAGE_DENIED: PACKAGE_SCOPE_REMEDIATION,
  WRITE_SAFETY_PACKAGE_NOT_ALLOWED: PACKAGE_SCOPE_REMEDIATION,
  WRITE_SAFETY_PACKAGE_REQUIRED: PACKAGE_SCOPE_REMEDIATION,
  WRITE_SAFETY_TRANSPORT_DENIED: TRANSPORT_SCOPE_REMEDIATION,
  WRITE_SAFETY_TRANSPORT_NOT_ALLOWED: TRANSPORT_SCOPE_REMEDIATION,
  WRITE_SAFETY_TRANSPORT_REQUIRED: TRANSPORT_SCOPE_REMEDIATION,
  WRITE_SAFETY_UNKNOWN_OPERATION_DENIED:
    'Use an inventoried command path. If strict unknown-operation mode was configured intentionally, review ADT_WRITE_SAFETY_UNKNOWN_OPERATIONS; unknown mutation-shaped operations are not implicitly trusted.',
};

function remediation(reasonCode: WriteSafetyPolicyReasonCode): string {
  return (
    REMEDIATION_BY_REASON_CODE[reasonCode] ??
    'Review the configured ADT_WRITE_SAFETY_* policy before retrying.'
  );
}

function jsonOutputEnabled(command: Command): boolean {
  const options = command.optsWithGlobals() as CommandValues;
  const format = stringValue(options.format)?.toLowerCase();
  return options.json === true || format === 'json' || format === 'structured';
}

function denialPayload(
  operation: string,
  decision: WriteSafetyPolicyDecision,
): Record<string, unknown> {
  const remediationText = remediation(decision.reasonCode);
  return {
    error: {
      code: decision.reasonCode,
      message: `Write-safety policy denied CLI command '${operation}'. ${decision.reason} ${remediationText}`,
    },
    writeSafety: {
      decision: decision.decision,
      reasonCode: decision.reasonCode,
      reason: decision.reason,
      remediation: remediationText,
      policyVersion: decision.policyVersion,
      operation,
      inventoryEntryId: decision.matchedEntry?.id,
      effectiveRiskClasses: decision.effectiveRiskClasses,
      unknownOperation: decision.unknownOperation,
      inputDependent: decision.inputDependent,
      mutationSuppressed: decision.mutationSuppressed,
    },
  };
}

function reportDenial(
  command: Command,
  operation: string,
  payload: Record<string, unknown>,
): void {
  if (jsonOutputEnabled(command)) {
    process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  const error = payload.error as { code: string; message: string };
  process.stderr.write(
    `❌ ${error.message}\n` +
      `   Reason code: ${error.code}\n` +
      `   Command: ${operation}\n`,
  );
}

function throwIfCliWriteSafetyDeny(
  command: Command,
  operation: string,
  decision: WriteSafetyPolicyDecision | undefined,
): void {
  if (decision?.decision !== 'deny') return;

  const payload = denialPayload(operation, decision);
  reportDenial(command, operation, payload);
  throw new CliWriteSafetyDenialError(
    operation,
    decision,
    (payload.error as { message: string }).message,
  );
}

/**
 * Enforce one resolved policy for a parsed executing command. Denials are
 * reported once and then thrown so Commander's action is never invoked.
 */
export function enforceCliWriteSafety(
  command: Command,
  policy: ResolvedWriteSafetyPolicy | undefined,
): void {
  if (!policy) return;
  const operation = cliCommandOperation(command);
  const decision = evaluateCliWriteSafety(command, policy);
  throwIfCliWriteSafetyDeny(command, operation, decision);
}

type PolicyLoader = (
  command: Command,
) => Promise<ResolvedWriteSafetyPolicy | undefined>;

const defaultPolicyLoader: PolicyLoader = async (command) => {
  const options = command.optsWithGlobals() as CommandValues;
  return loadCliWriteSafetyPolicy({
    cwd: process.cwd(),
    configPath: stringValue(options.config),
  });
};

type ParseAsyncMethod = Command['parseAsync'];
const runtimeScopedPrograms = new WeakSet<Command>();

function installParseAsyncRuntimeScope(program: Command): void {
  if (runtimeScopedPrograms.has(program)) return;
  runtimeScopedPrograms.add(program);
  const originalParseAsync = program.parseAsync.bind(
    program,
  ) as ParseAsyncMethod;
  program.parseAsync = ((...args: Parameters<ParseAsyncMethod>) =>
    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () =>
      originalParseAsync(...args),
    )) as ParseAsyncMethod;
}

/**
 * Install the single central Commander boundary. Hooks run after parsing and
 * before the leaf action for built-in and plugin-generated subcommands.
 */
export function registerCliWriteSafetyBoundary(
  program: Command,
  options: { loadPolicy?: PolicyLoader } = {},
): void {
  installParseAsyncRuntimeScope(program);
  // Invalid explicit audit configuration fails fast at CLI startup. The sink
  // itself stays lazy so a broken but well-formed path does not make
  // unaudited reads unavailable.
  const auditPath = resolveWriteSafetyAuditLogPath({ env: process.env });
  const loadPolicy = options.loadPolicy ?? defaultPolicyLoader;
  program.hook('preAction', async (_thisCommand, actionCommand) => {
    const policy = await loadPolicy(actionCommand);
    if (!policy) {
      setCurrentWriteSafetyRuntimeContext(undefined);
      return;
    }

    // Validate configuration for every enforced command. Creating the sink is
    // lazy: an existing but unwritable path affects only events selected for
    // audit, so ordinary read-only operations remain available.
    const audit = {
      correlationId: randomUUID(),
      ...(auditPath
        ? { sink: createJsonlWriteSafetyAuditSink(auditPath) }
        : {}),
    };
    const invocations = cliWriteSafetyInvocations(actionCommand);
    const outcome = evaluateWriteSafetyInvocationsWithAudit({
      invocations,
      policy,
      evaluationPoint: 'surface',
      audit,
    });
    const operation = cliCommandOperation(actionCommand);
    throwIfCliWriteSafetyDeny(
      actionCommand,
      operation,
      outcome.denial?.decision ?? outcome.first?.decision,
    );
    setCurrentWriteSafetyRuntimeContext({
      policy,
      invocations,
      audit,
    });
  });
}
