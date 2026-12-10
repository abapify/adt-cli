/**
 * Environment-backed write-safety configuration for MCP operators.
 *
 * The parser is intentionally small and strict: unknown values are startup
 * errors rather than a silent change in security posture.
 */

import {
  parseWriteSafetyDenyAction,
  resolveWriteSafetyPolicy,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
  type WriteSafetyUnknownOperationPolicy,
} from '@abapify/adt-services';
import {
  actionClassesForMcpTool,
  MCP_TOOL_SCOPE_CATALOGUE,
} from './tools/scope-catalogue';
import {
  isMcpOperationServedBySurface,
  mcpSurfacesServingOperation,
  type McpToolSurface,
} from './tool-surface';

export const MCP_WRITE_SAFETY_ENV = {
  readOnly: 'MCP_WRITE_SAFETY_READ_ONLY',
  allowWrites: 'MCP_WRITE_SAFETY_ALLOW_WRITES',
  allowActivation: 'MCP_WRITE_SAFETY_ALLOW_ACTIVATION',
  allowTransportMutation: 'MCP_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION',
  allowDestructiveDelete: 'MCP_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE',
  allowExternalSideEffects: 'MCP_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS',
  allowObjectTypes: 'MCP_WRITE_SAFETY_ALLOW_OBJECT_TYPES',
  denyObjectTypes: 'MCP_WRITE_SAFETY_DENY_OBJECT_TYPES',
  allowPackagePatterns: 'MCP_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS',
  denyPackagePatterns: 'MCP_WRITE_SAFETY_DENY_PACKAGE_PATTERNS',
  allowTransports: 'MCP_WRITE_SAFETY_ALLOW_TRANSPORTS',
  denyTransports: 'MCP_WRITE_SAFETY_DENY_TRANSPORTS',
  denyActions: 'MCP_WRITE_SAFETY_DENY_ACTIONS',
  unknownOperations: 'MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS',
} as const;

type Env = Readonly<Record<string, string | undefined>>;

export class McpWriteSafetyConfigError extends Error {
  override readonly name = 'McpWriteSafetyConfigError';
}

function parseBooleanEnv(
  env: Env,
  name: string,
  defaultValue: boolean,
): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new McpWriteSafetyConfigError(
    `${name} must be a boolean (1/0, true/false, yes/no, on/off); got ${JSON.stringify(raw)}`,
  );
}

function parseListEnv(env: Env, name: string): readonly string[] {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return [];
  const values = raw.split(',').map((value) => value.trim());
  if (values.some((value) => value.length === 0)) {
    throw new McpWriteSafetyConfigError(
      `${name} must be a comma-separated list without empty entries`,
    );
  }
  return values;
}

function parseUnknownOperationsEnv(
  env: Env,
): WriteSafetyUnknownOperationPolicy {
  const raw = env[MCP_WRITE_SAFETY_ENV.unknownOperations];
  if (raw === undefined || raw.trim() === '') return 'deny-unless-read-shaped';
  const normalized = raw.trim();
  if (normalized === 'deny-unless-read-shaped' || normalized === 'deny') {
    return normalized;
  }
  throw new McpWriteSafetyConfigError(
    `${MCP_WRITE_SAFETY_ENV.unknownOperations} must be "deny-unless-read-shaped" or "deny"`,
  );
}

function validateDenyActionAgainstCatalogue(rule: string): void {
  const matcher = parseWriteSafetyDenyAction(rule);
  const scope = MCP_TOOL_SCOPE_CATALOGUE[matcher.operation];
  if (!scope) {
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions operation ${JSON.stringify(matcher.operation)} is not present in MCP_TOOL_SCOPE_CATALOGUE`,
    );
  }
  if (matcher.kind === 'operation') return;

  const actionClasses = actionClassesForMcpTool(matcher.operation);
  if (!actionClasses) {
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions rule ${JSON.stringify(rule)} is action-qualified, but ${matcher.operation} has no dynamic action catalogue`,
    );
  }
  const matches =
    matcher.kind === 'exact-action'
      ? Object.hasOwn(actionClasses, matcher.action)
      : Object.keys(actionClasses).some((action) =>
          action.startsWith(matcher.actionPrefix),
        );
  if (!matches) {
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions rule ${JSON.stringify(rule)} does not match any declared action for ${matcher.operation}`,
    );
  }
}

/**
 * Resolve shared policy grammar and then apply the MCP static catalogue
 * boundary. This is the small MCP-specific seam: catalogue validation is not
 * part of the transport-neutral shared evaluator.
 */
export function resolveMcpWriteSafetyPolicy(
  policy: WriteSafetyPolicy = {},
): ResolvedWriteSafetyPolicy {
  const resolved = resolveWriteSafetyPolicy(policy);
  for (const rule of resolved.denyActions) {
    validateDenyActionAgainstCatalogue(rule);
  }
  return resolved;
}

/**
 * Production-composition validation for exact deny-action operation identity.
 * The caller must resolve/validate the policy first; this seam adds only the
 * active MCP surface membership contract and intentionally does not alter
 * grammar, action matching, enforcement, or discovery projection semantics.
 */
export function validateMcpWriteSafetyPolicyForSurface(
  policy: ResolvedWriteSafetyPolicy,
  toolSurface: McpToolSurface,
): void {
  for (const rule of policy.denyActions) {
    const matcher = parseWriteSafetyDenyAction(rule);
    if (isMcpOperationServedBySurface(matcher.operation, toolSurface)) {
      continue;
    }
    const servingSurfaces = mcpSurfacesServingOperation(matcher.operation);
    const surfaceGuidance =
      servingSurfaces.length > 0
        ? `select a surface that serves it (${servingSurfaces.join(' or ')})`
        : 'correct the operation identity';
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions rule ${JSON.stringify(rule)} uses operation ${JSON.stringify(matcher.operation)}, which is not served by active MCP tool surface ${JSON.stringify(toolSurface)}. Remove the rule or ${surfaceGuidance}.`,
    );
  }
}

/**
 * Load the MCP write-safety policy from environment variables.
 *
 * `MCP_WRITE_SAFETY_ALLOW_WRITES=1` is the explicit general write opt-in and
 * implicitly clears the read-only kill switch unless read-only was explicitly
 * configured. High-risk gates never become implicit.
 */
export function writeSafetyPolicyFromEnv(
  env: Env = process.env,
): ResolvedWriteSafetyPolicy {
  const allowWrites = parseBooleanEnv(
    env,
    MCP_WRITE_SAFETY_ENV.allowWrites,
    false,
  );
  const readOnlyWasSet = Boolean(env[MCP_WRITE_SAFETY_ENV.readOnly]?.trim());
  const readOnly = parseBooleanEnv(
    env,
    MCP_WRITE_SAFETY_ENV.readOnly,
    !allowWrites,
  );
  if (allowWrites && readOnlyWasSet && readOnly) {
    throw new McpWriteSafetyConfigError(
      `${MCP_WRITE_SAFETY_ENV.allowWrites}=true conflicts with ${MCP_WRITE_SAFETY_ENV.readOnly}=true`,
    );
  }

  const policy: WriteSafetyPolicy = {
    schemaVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    readOnly,
    allowWrites,
    allowActivation: parseBooleanEnv(
      env,
      MCP_WRITE_SAFETY_ENV.allowActivation,
      false,
    ),
    allowTransportMutation: parseBooleanEnv(
      env,
      MCP_WRITE_SAFETY_ENV.allowTransportMutation,
      false,
    ),
    allowDestructiveDelete: parseBooleanEnv(
      env,
      MCP_WRITE_SAFETY_ENV.allowDestructiveDelete,
      false,
    ),
    allowExternalSideEffects: parseBooleanEnv(
      env,
      MCP_WRITE_SAFETY_ENV.allowExternalSideEffects,
      false,
    ),
    allowObjectTypes: parseListEnv(env, MCP_WRITE_SAFETY_ENV.allowObjectTypes),
    denyObjectTypes: parseListEnv(env, MCP_WRITE_SAFETY_ENV.denyObjectTypes),
    allowPackagePatterns: parseListEnv(
      env,
      MCP_WRITE_SAFETY_ENV.allowPackagePatterns,
    ),
    denyPackagePatterns: parseListEnv(
      env,
      MCP_WRITE_SAFETY_ENV.denyPackagePatterns,
    ),
    allowTransports: parseListEnv(env, MCP_WRITE_SAFETY_ENV.allowTransports),
    denyTransports: parseListEnv(env, MCP_WRITE_SAFETY_ENV.denyTransports),
    denyActions: parseListEnv(env, MCP_WRITE_SAFETY_ENV.denyActions),
    unknownOperations: parseUnknownOperationsEnv(env),
  };
  return resolveMcpWriteSafetyPolicy(policy);
}
