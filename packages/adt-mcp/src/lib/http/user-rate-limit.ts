/**
 * Layer-2 per-authenticated-principal MCP tool-call quota plumbing.
 *
 * This is intentionally separate from the Layer-1 per-client-IP HTTP-edge
 * limiter: it runs after authentication inside registered tool dispatch, is
 * disabled by default, and is scoped to one in-memory HTTP handler (normally
 * one handler per standalone process).
 */
import { createHash } from 'node:crypto';
import type { AuthMode, UserHint } from './auth';
import type { TrustedMcpInvocationClaims } from './invocation';
import { FixedWindowRateLimiter, type RateLimitDecision } from './rate-limit';
import type { McpToolCallAdmissionHook } from '../tools/tool-admission';

export const DEFAULT_MCP_USER_RATE_LIMIT_PER_MINUTE = 0;
export const MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING = 1000000;

export interface McpUserRateLimitConfigInput {
  /** Embedded-programmatic server option; highest precedence, including explicit 0. */
  serverOption?: number;
  /** Raw CLI flag value; wins over the environment when present. */
  cliValue?: string;
  /** Environment value; used only when neither higher-precedence value exists. */
  envValue?: string;
}

function parseUserRateLimitPerMinute(
  value: number | string,
  source: string,
): number {
  let limit: number;
  if (typeof value === 'number') {
    limit = value;
  } else {
    if (!/^\d+$/u.test(value)) {
      throw new Error(
        `Invalid MCP user rate limit from ${source}: expected a base-10 integer between 0 (disabled) and ${MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING} tool calls per minute`,
      );
    }
    limit = Number(value);
  }
  if (
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING
  ) {
    throw new Error(
      `Invalid MCP user rate limit from ${source}: expected a safe integer between 0 (disabled) and ${MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING} tool calls per minute`,
    );
  }
  return limit;
}

/**
 * Resolve the per-principal tool-call quota using server option > CLI flag >
 * environment > default. Unlike the Layer-1 edge limiter, the default is 0
 * (disabled) for adoption-safe opt-in rollout.
 */
export function resolveMcpUserRateLimitPerMinute(
  input: McpUserRateLimitConfigInput = {},
): number {
  if (input.serverOption !== undefined) {
    return parseUserRateLimitPerMinute(
      input.serverOption,
      'explicit server option',
    );
  }
  if (input.cliValue !== undefined) {
    return parseUserRateLimitPerMinute(input.cliValue, 'CLI flag');
  }
  if (input.envValue !== undefined) {
    return parseUserRateLimitPerMinute(
      input.envValue,
      'MCP_USER_RATE_LIMIT_PER_MINUTE',
    );
  }
  return DEFAULT_MCP_USER_RATE_LIMIT_PER_MINUTE;
}

export interface McpUserRateLimitIdentityInput {
  readonly authMode: AuthMode;
  readonly userHint?: UserHint;
  readonly invocation?: TrustedMcpInvocationClaims;
}

type CanonicalUserRateLimitIdentity =
  | readonly ['proxy-user', string]
  | readonly ['oauth-user', string]
  | readonly ['invocation-principal', string]
  | readonly ['anonymous'];

function nonEmpty(value: string | undefined): string | undefined {
  // Preserve the exact authenticated identity. Trimming here would collapse
  // distinct provider-side identities such as `alice` and `alice ` into one
  // quota bucket; only the truly empty string is identity-less.
  return value !== undefined && value.length > 0 ? value : undefined;
}

/**
 * Canonical identity tuple for quota keying. Only identity already accepted by
 * the configured auth middleware is considered. Bearer mode, auth mode none,
 * and accepted identity-less credentials deliberately share anonymous.
 */
export function canonicalMcpUserRateLimitIdentity(
  input: McpUserRateLimitIdentityInput,
): CanonicalUserRateLimitIdentity {
  if (input.authMode === 'invocation') {
    const principal = nonEmpty(input.invocation?.principal);
    if (principal) return ['invocation-principal', principal];
    return ['anonymous'];
  }
  if (input.authMode === 'proxy' || input.authMode === 'oauth') {
    const user = nonEmpty(input.userHint?.user);
    if (user) return [`${input.authMode}-user`, user] as const;
  }
  return ['anonymous'];
}

/** JSON tuple encoding prevents kind/value boundary collisions. */
export function encodeMcpUserRateLimitIdentity(
  input: McpUserRateLimitIdentityInput,
): string {
  return JSON.stringify(canonicalMcpUserRateLimitIdentity(input));
}

/**
 * Fixed-length bucket key. Raw principals are user-controlled and can be PII,
 * so only the SHA-256 digest of the canonical tuple reaches the limiter map.
 */
export function mcpUserRateLimitBucketKey(
  input: McpUserRateLimitIdentityInput,
): string {
  return createHash('sha256')
    .update(encodeMcpUserRateLimitIdentity(input), 'utf8')
    .digest('hex');
}

export interface McpUserRateLimitedToolResult {
  readonly isError: true;
  readonly content: readonly [{ readonly type: 'text'; readonly text: string }];
}

/** Deterministic tool-error payload with no identity, key, input, or credential material. */
export function mcpUserRateLimitedToolResult(
  decision: RateLimitDecision,
): McpUserRateLimitedToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          error: 'rate_limited',
          retryAfterSeconds: decision.resetSeconds,
          limitPerMinute: decision.limit,
          message: 'Per-user MCP tool-call rate limit exceeded',
        }),
      },
    ],
  };
}

/**
 * Count one registered tool dispatch for the session-lifetime bucket. Denials
 * are terminal MCP tool results; allowed dispatches return undefined so the
 * existing write-safety/scope/handler pipeline continues unchanged.
 */
export function createMcpUserRateLimitAdmission(input: {
  readonly limiter: FixedWindowRateLimiter;
  readonly bucketKey: string;
}): McpToolCallAdmissionHook {
  return () => {
    const decision = input.limiter.check(input.bucketKey);
    return decision.allowed
      ? undefined
      : mcpUserRateLimitedToolResult(decision);
  };
}
