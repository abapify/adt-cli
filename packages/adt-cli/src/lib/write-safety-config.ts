/**
 * CLI write-safety configuration.
 *
 * The CLI surface is opt-in: no `ADT_WRITE_SAFETY_*` variable and no
 * `writeSafety` config object means enforcement is disabled and interactive
 * CLI behavior remains unchanged.
 */

import {
  resolveWriteSafetyPolicy,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  WriteSafetyPolicyError,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
  type WriteSafetyUnknownOperationPolicy,
} from '@abapify/adt-services';
import type { AdtCliConfig } from '@abapify/adt-plugin';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CLI_WRITE_SAFETY_ENV = {
  readOnly: 'ADT_WRITE_SAFETY_READ_ONLY',
  allowWrites: 'ADT_WRITE_SAFETY_ALLOW_WRITES',
  allowActivation: 'ADT_WRITE_SAFETY_ALLOW_ACTIVATION',
  allowTransportMutation: 'ADT_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION',
  allowDestructiveDelete: 'ADT_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE',
  allowExternalSideEffects: 'ADT_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS',
  allowObjectTypes: 'ADT_WRITE_SAFETY_ALLOW_OBJECT_TYPES',
  denyObjectTypes: 'ADT_WRITE_SAFETY_DENY_OBJECT_TYPES',
  allowPackagePatterns: 'ADT_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS',
  denyPackagePatterns: 'ADT_WRITE_SAFETY_DENY_PACKAGE_PATTERNS',
  allowTransports: 'ADT_WRITE_SAFETY_ALLOW_TRANSPORTS',
  denyTransports: 'ADT_WRITE_SAFETY_DENY_TRANSPORTS',
  denyActions: 'ADT_WRITE_SAFETY_DENY_ACTIONS',
  unknownOperations: 'ADT_WRITE_SAFETY_UNKNOWN_OPERATIONS',
} as const;

type Env = Readonly<Record<string, string | undefined>>;

export class CliWriteSafetyConfigError extends Error {
  override readonly name = 'CliWriteSafetyConfigError';
}

const BOOLEAN_ENV_KEYS = [
  'readOnly',
  'allowWrites',
  'allowActivation',
  'allowTransportMutation',
  'allowDestructiveDelete',
  'allowExternalSideEffects',
] as const;

const LIST_ENV_KEYS = [
  'allowObjectTypes',
  'denyObjectTypes',
  'allowPackagePatterns',
  'denyPackagePatterns',
  'allowTransports',
  'denyTransports',
  'denyActions',
] as const;

type BooleanEnvKey = (typeof BOOLEAN_ENV_KEYS)[number];
type ListEnvKey = (typeof LIST_ENV_KEYS)[number];

type ParsedEnvPolicy = Partial<
  Pick<WriteSafetyPolicy, BooleanEnvKey | ListEnvKey | 'unknownOperations'>
>;

function parseBooleanEnv(env: Env, name: string): boolean | undefined {
  const raw = env[name];
  if (raw === undefined) return undefined;
  if (raw.trim() === '') {
    throw new CliWriteSafetyConfigError(`${name} must not be empty`);
  }
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new CliWriteSafetyConfigError(
    `${name} must be a boolean (1/0, true/false, yes/no, on/off)`,
  );
}

function parseListEnv(env: Env, name: string): readonly string[] | undefined {
  const raw = env[name];
  if (raw === undefined) return undefined;
  if (raw.trim() === '') {
    throw new CliWriteSafetyConfigError(`${name} must not be empty`);
  }
  const values = raw.split(',').map((value) => value.trim());
  if (values.some((value) => value.length === 0)) {
    throw new CliWriteSafetyConfigError(
      `${name} must be a comma-separated list without empty entries`,
    );
  }
  return values;
}

function parseUnknownOperationsEnv(
  env: Env,
): WriteSafetyUnknownOperationPolicy | undefined {
  const name = CLI_WRITE_SAFETY_ENV.unknownOperations;
  const raw = env[name];
  if (raw === undefined) return undefined;
  if (raw.trim() === '') {
    throw new CliWriteSafetyConfigError(`${name} must not be empty`);
  }
  const normalized = raw.trim();
  if (normalized === 'deny-unless-read-shaped' || normalized === 'deny') {
    return normalized;
  }
  throw new CliWriteSafetyConfigError(
    `${name} must be "deny-unless-read-shaped" or "deny"`,
  );
}

function setDefinedPolicyValue(
  parsed: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  if (value === undefined) return;
  parsed[key] = value;
}

function parseEnvPolicy(env: Env): ParsedEnvPolicy {
  const parsed: Record<string, unknown> = {};
  for (const key of BOOLEAN_ENV_KEYS) {
    setDefinedPolicyValue(
      parsed,
      key,
      parseBooleanEnv(env, CLI_WRITE_SAFETY_ENV[key]),
    );
  }
  for (const key of LIST_ENV_KEYS) {
    setDefinedPolicyValue(
      parsed,
      key,
      parseListEnv(env, CLI_WRITE_SAFETY_ENV[key]),
    );
  }
  setDefinedPolicyValue(
    parsed,
    'unknownOperations',
    parseUnknownOperationsEnv(env),
  );
  return parsed as ParsedEnvPolicy;
}

/** True when at least one CLI write-safety environment variable is present. */
export function hasCliWriteSafetyEnv(env: Env = process.env): boolean {
  return Object.values(CLI_WRITE_SAFETY_ENV).some(
    (name) => env[name] !== undefined,
  );
}

type MergeablePolicy = Pick<
  WriteSafetyPolicy,
  BooleanEnvKey | ListEnvKey | 'unknownOperations'
>;

function isPolicyContainer(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object') return false;
  if (value === null) return false;
  return !Array.isArray(value);
}

function fileWriteSafetyPolicy(
  fileWriteSafety: unknown,
): WriteSafetyPolicy | undefined {
  if (fileWriteSafety === undefined) return undefined;
  if (!isPolicyContainer(fileWriteSafety)) {
    throw new CliWriteSafetyConfigError(
      'CLI config writeSafety must be a non-null object using the shared write-safety policy contract',
    );
  }
  return fileWriteSafety as WriteSafetyPolicy;
}

function mergePolicyValue<K extends keyof MergeablePolicy>(
  filePolicy: WriteSafetyPolicy | undefined,
  envPolicy: ParsedEnvPolicy,
  key: K,
): MergeablePolicy[K] | undefined {
  return envPolicy[key] ?? filePolicy?.[key];
}

function mergedPolicyFields(
  filePolicy: WriteSafetyPolicy | undefined,
  envPolicy: ParsedEnvPolicy,
): MergeablePolicy {
  return {
    readOnly: mergePolicyValue(filePolicy, envPolicy, 'readOnly'),
    allowWrites: mergePolicyValue(filePolicy, envPolicy, 'allowWrites'),
    allowActivation: mergePolicyValue(filePolicy, envPolicy, 'allowActivation'),
    allowTransportMutation: mergePolicyValue(
      filePolicy,
      envPolicy,
      'allowTransportMutation',
    ),
    allowDestructiveDelete: mergePolicyValue(
      filePolicy,
      envPolicy,
      'allowDestructiveDelete',
    ),
    allowExternalSideEffects: mergePolicyValue(
      filePolicy,
      envPolicy,
      'allowExternalSideEffects',
    ),
    allowObjectTypes: mergePolicyValue(
      filePolicy,
      envPolicy,
      'allowObjectTypes',
    ),
    denyObjectTypes: mergePolicyValue(filePolicy, envPolicy, 'denyObjectTypes'),
    allowPackagePatterns: mergePolicyValue(
      filePolicy,
      envPolicy,
      'allowPackagePatterns',
    ),
    denyPackagePatterns: mergePolicyValue(
      filePolicy,
      envPolicy,
      'denyPackagePatterns',
    ),
    allowTransports: mergePolicyValue(filePolicy, envPolicy, 'allowTransports'),
    denyTransports: mergePolicyValue(filePolicy, envPolicy, 'denyTransports'),
    denyActions: mergePolicyValue(filePolicy, envPolicy, 'denyActions'),
    unknownOperations: mergePolicyValue(
      filePolicy,
      envPolicy,
      'unknownOperations',
    ),
  };
}

function hasExplicitReadOnly(
  filePolicy: WriteSafetyPolicy | undefined,
  envPolicy: ParsedEnvPolicy,
): boolean {
  if (filePolicy?.readOnly !== undefined) return true;
  return envPolicy.readOnly !== undefined;
}

interface WriteIntentConfiguration {
  allowWrites: boolean | undefined;
  readOnly: boolean | undefined;
  readOnlyExplicit: boolean;
}

function assertCompatibleWriteIntent(intent: WriteIntentConfiguration): void {
  if (intent.allowWrites !== true) return;
  if (!intent.readOnlyExplicit) return;
  if (intent.readOnly !== true) return;
  throw new CliWriteSafetyConfigError(
    `${CLI_WRITE_SAFETY_ENV.allowWrites}=true conflicts with ${CLI_WRITE_SAFETY_ENV.readOnly}=true or writeSafety.readOnly=true`,
  );
}

function whenUndefined<T>(value: T | undefined, fallback: () => T): T {
  return value === undefined ? fallback() : value;
}

function resolvePolicyDocument(
  policy: WriteSafetyPolicy,
): ResolvedWriteSafetyPolicy {
  try {
    return resolveWriteSafetyPolicy(policy);
  } catch (error) {
    if (error instanceof WriteSafetyPolicyError) {
      throw new CliWriteSafetyConfigError(
        `Invalid CLI write-safety policy: ${error.message}`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Resolve file and environment configuration into the shared policy.
 *
 * Activation is explicit. Once activated, omitted posture fields use the same
 * safe default as the shared contract. Environment values override individual
 * file values. `allowWrites=true` clears the read-only default only when
 * read-only was not explicitly configured.
 */
export function resolveCliWriteSafetyPolicy(
  fileWriteSafety: unknown,
  env: Env = process.env,
): ResolvedWriteSafetyPolicy | undefined {
  const filePolicy = fileWriteSafetyPolicy(fileWriteSafety);
  const envPolicy = parseEnvPolicy(env);
  if (!filePolicy && Object.keys(envPolicy).length === 0) return undefined;

  const merged = mergedPolicyFields(filePolicy, envPolicy);
  const readOnlyExplicit = hasExplicitReadOnly(filePolicy, envPolicy);
  assertCompatibleWriteIntent({
    allowWrites: merged.allowWrites,
    readOnly: merged.readOnly,
    readOnlyExplicit,
  });

  return resolvePolicyDocument({
    schemaVersion: whenUndefined(
      filePolicy?.schemaVersion,
      () => WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    ),
    ...merged,
    readOnly: whenUndefined(merged.readOnly, () => merged.allowWrites !== true),
    allowWrites: whenUndefined(merged.allowWrites, () => false),
  });
}

const CONFIG_NAMES = ['adt.config.ts', 'adt.config.js', 'adt.config.mjs'];

/**
 * Strictly import a CLI config module for the security boundary. Unlike the
 * plugin loader, a present-but-unimportable config cannot be treated as the
 * absence of policy configuration.
 */
async function importStrictCliConfig(
  configPath: string,
): Promise<AdtCliConfig> {
  try {
    const module = (await import(pathToFileURL(configPath).href)) as {
      default?: unknown;
    } & Record<string, unknown>;
    return (module.default ?? module) as AdtCliConfig;
  } catch (error) {
    throw new CliWriteSafetyConfigError(
      `Failed to load CLI config for write-safety evaluation: ${configPath}`,
      { cause: error },
    );
  }
}

function configSearchDirs(cwd: string): string[] {
  const dirs: string[] = [];
  let dir = cwd;
  while (true) {
    dirs.push(dir);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirs;
}

function existingConfigPath(dir: string): string | undefined {
  for (const name of CONFIG_NAMES) {
    const configPath = resolve(dir, name);
    if (existsSync(configPath)) return configPath;
  }
  return undefined;
}

async function loadExplicitCliConfig(
  cwd: string,
  explicitConfigPath: string,
): Promise<AdtCliConfig> {
  if (/\.\./.test(explicitConfigPath)) {
    throw new CliWriteSafetyConfigError(
      'Explicit CLI config file for write-safety evaluation must not contain path traversal segments',
    );
  }
  const configPath = resolve(cwd, explicitConfigPath);
  return importStrictCliConfig(configPath);
}

/** Find and strictly import the first config file from cwd upward. */
async function loadStrictCliConfig(
  cwd: string,
  explicitConfigPath?: string,
): Promise<AdtCliConfig | undefined> {
  if (explicitConfigPath) {
    return loadExplicitCliConfig(cwd, explicitConfigPath);
  }

  for (const dir of configSearchDirs(cwd)) {
    const configPath = existingConfigPath(dir);
    if (configPath) return importStrictCliConfig(configPath);
  }
  return undefined;
}

/**
 * Load CLI write-safety policy from the same CLI config file used for command
 * plugins, then apply `ADT_WRITE_SAFETY_*` environment overrides.
 *
 * Config loading is intentionally strict in this security path. If an
 * explicit config is missing or a discovered config cannot be imported, the
 * invocation fails closed instead of silently disabling write safety.
 */
export async function loadCliWriteSafetyPolicy(options: {
  cwd: string;
  configPath?: string;
  env?: Env;
}): Promise<ResolvedWriteSafetyPolicy | undefined> {
  const env = options.env ?? process.env;
  const config = await loadStrictCliConfig(options.cwd, options.configPath);
  return resolveCliWriteSafetyPolicy(config?.writeSafety, env);
}
