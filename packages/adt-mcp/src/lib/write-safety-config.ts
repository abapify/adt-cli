/**
 * Environment-backed write-safety configuration for MCP operators.
 *
 * The parser is intentionally small and strict: unknown values are startup
 * errors rather than a silent change in security posture.
 */

import {
  resolveWriteSafetyPolicy,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
  type WriteSafetyUnknownOperationPolicy,
} from '@abapify/adt-services';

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
    unknownOperations: parseUnknownOperationsEnv(env),
  };
  return resolveWriteSafetyPolicy(policy);
}
