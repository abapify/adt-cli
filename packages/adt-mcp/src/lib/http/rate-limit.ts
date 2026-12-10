/**
 * Layer-1 HTTP-edge per-client-IP fixed-window rate limiting for `/mcp`
 * traffic. Kept separate from the session/routing pipeline so configuration
 * validation, key normalization, window accounting, and the deterministic
 * over-limit response have one small ownership boundary.
 *
 * The edge pipeline is not by itself a per-user quota, SAP-bound concurrency
 * control, or multi-instance/global limiter. The fixed-window store is generic
 * and is also reused by the optional authenticated-principal tool-call quota;
 * every store remains in-memory and per-process with deterministic
 * expiry-bounded cleanup. Multi-instance deployments need edge/proxy
 * coordination for a global limit.
 */
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import ipaddr from 'ipaddr.js';
import { writeEarlyAdmissionRejection } from './request-admission';

export const DEFAULT_MCP_HTTP_RATE_LIMIT_PER_MINUTE = 600;
export const MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING = 1000000;
export const RATE_LIMIT_WINDOW_MS = 60_000;

export interface McpHttpRateLimitConfigInput {
  /** Embedded-programmatic server option; highest precedence. */
  serverOption?: number;
  /** Raw CLI flag value; wins over the environment when present. */
  cliValue?: string;
  /** Environment value; used only when neither higher-precedence value exists. */
  envValue?: string;
}

export interface McpHttpTrustProxyConfigInput {
  /** Explicit server/CLI value; wins over the environment when defined. */
  explicitValue?: boolean;
  /** Environment value; used only when no explicit value exists. */
  envValue?: string;
}

/**
 * Resolve trusted-proxy keying without implicit trust. An explicit boolean
 * value wins even when false; otherwise the same truthy environment spelling
 * used by the standalone CLI is honored for embedded handlers.
 */
export function resolveMcpHttpTrustProxy(
  input: McpHttpTrustProxyConfigInput = {},
): boolean {
  if (input.explicitValue !== undefined) return input.explicitValue;
  if (!input.envValue) return false;
  return ['1', 'true', 'yes', 'on'].includes(input.envValue.toLowerCase());
}

function parseRateLimitPerMinute(
  value: number | string,
  source: string,
): number {
  let limit: number;
  if (typeof value === 'number') {
    limit = value;
  } else {
    if (!/^\d+$/u.test(value)) {
      throw new Error(
        `Invalid MCP HTTP rate limit from ${source}: expected a base-10 integer between 0 (disabled) and ${MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING} requests per minute`,
      );
    }
    limit = Number(value);
  }
  if (
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING
  ) {
    throw new Error(
      `Invalid MCP HTTP rate limit from ${source}: expected a safe integer between 0 (disabled) and ${MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING} requests per minute`,
    );
  }
  return limit;
}

/**
 * Resolve the per-client-IP `/mcp` edge rate limit using the explicit
 * precedence chain server option > CLI flag > environment > default. A
 * resolved value of `0` explicitly disables the limiter.
 */
export function resolveMcpHttpRateLimitPerMinute(
  input: McpHttpRateLimitConfigInput = {},
): number {
  if (input.serverOption !== undefined) {
    return parseRateLimitPerMinute(
      input.serverOption,
      'explicit server option',
    );
  }
  if (input.cliValue !== undefined) {
    return parseRateLimitPerMinute(input.cliValue, 'CLI flag');
  }
  if (input.envValue !== undefined) {
    return parseRateLimitPerMinute(
      input.envValue,
      'MCP_HTTP_RATE_LIMIT_PER_MINUTE',
    );
  }
  return DEFAULT_MCP_HTTP_RATE_LIMIT_PER_MINUTE;
}

/**
 * Normalize a client IP address into a rate-limit bucket key that resists
 * naive address rotation:
 *
 *   - IPv4 addresses key as their canonical dotted-quad form.
 *   - IPv4-mapped IPv6 addresses key as the embedded canonical IPv4 address,
 *     sharing the plain IPv4 bucket.
 *   - Other IPv6 addresses key by their /56 prefix (a typical single end-site
 *     allocation), so rotation inside one prefix shares a bucket while
 *     distinct prefixes stay independent.
 *   - Missing or unparseable addresses share one `unknown` bucket so a stack
 *     that fails to surface peer addresses cannot escape accounting.
 */
export function normalizeClientIpKey(address: string | undefined): string {
  if (!address) return 'unknown';
  let parsed: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    parsed = ipaddr.parse(address);
  } catch {
    return 'unknown';
  }
  if (parsed.kind() === 'ipv4') {
    return parsed.toString();
  }
  const v6 = parsed as ipaddr.IPv6;
  if (v6.isIPv4MappedAddress()) {
    return v6.toIPv4Address().toString();
  }
  // /56 normalization: keep the first 48 bits (three 16-bit parts) plus the
  // high 8 bits of the fourth part; zero everything below bit 56.
  const masked = v6.parts.slice();
  masked[3] = (masked[3] ?? 0) & 0xff00;
  for (let i = 4; i < 8; i++) masked[i] = 0;
  return `v6/56:${masked.map((part) => part.toString(16)).join(':')}`;
}

/**
 * Derive the rate-limit bucket key for a request. By default only the socket
 * remote address is used and `X-Forwarded-For` is never trusted implicitly.
 * The explicit trusted-proxy opt-in reads the leftmost forwarding entry only;
 * missing or unparseable forwarding input fails closed to the socket address
 * rather than trusting later attacker-controlled list members. The opt-in is
 * valid only behind a proxy that strips client-supplied forwarding headers.
 */
export function clientIpKeyFromRequest(
  req: http.IncomingMessage,
  trustProxy: boolean,
): string {
  if (trustProxy) {
    const header = req.headers['x-forwarded-for'];
    const raw = Array.isArray(header) ? header[0] : header;
    if (raw) {
      const leftmost = raw.split(',')[0]?.trim();
      if (leftmost && ipaddr.isValid(leftmost)) {
        return normalizeClientIpKey(leftmost);
      }
    }
  }
  return normalizeClientIpKey(req.socket.remoteAddress);
}

export interface RateLimitDecision {
  readonly limit: number;
  readonly remaining: number;
  /** Seconds until the current fixed window ends. */
  readonly resetSeconds: number;
  readonly allowed: boolean;
}

export interface FixedWindowRateLimiterOptions {
  readonly limitPerMinute: number;
  /** Window length in ms; fixed at 60 seconds in production. */
  readonly windowMs?: number;
  /** Injectable clock for deterministic tests. */
  readonly now?: () => number;
  /**
   * Upper bound on concurrently tracked keys. One slot is reserved for a
   * shared overflow bucket so same-window key churn cannot evict and reset
   * established active buckets; expired windows are purged deterministically.
   */
  readonly maxKeys?: number;
}

interface WindowEntry {
  windowStart: number;
  count: number;
}

const DEFAULT_MAX_KEYS = 8192;

/**
 * Per-client-key fixed-window counter. The store is in-memory and
 * per-process; it deliberately makes no cross-instance claim.
 */
export class FixedWindowRateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly maxKeys: number;
  private readonly entries = new Map<string, WindowEntry>();
  private lastNowMs: number | undefined;
  private lastPurgedWindowStart: number | undefined;
  /**
   * Reserved aggregate bucket for keys that arrive after regular capacity is
   * reached. It cannot collide with normalized IP keys because those never
   * contain NUL bytes. Keeping one reserved overflow slot means same-window
   * key churn cannot evict and reset established client buckets.
   */
  private static readonly OVERFLOW_KEY = '\0fixed-window-overflow';

  constructor(options: FixedWindowRateLimiterOptions) {
    this.limit = options.limitPerMinute;
    this.windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
    this.now = options.now ?? (() => performance.now());
    this.maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
  }

  /**
   * Count one request for `key` in the current fixed window and report the
   * post-decrement window state. The check is atomic with the count so the
   * decision and the reported remaining allowance never disagree.
   *
   * Regular capacity deliberately excludes one reserved overflow slot. Once
   * regular capacity is full, additional same-window keys share that overflow
   * bucket instead of evicting established active buckets; otherwise key churn
   * could reset a victim's allowance and turn the memory bound into a bypass.
   */
  check(key: string): RateLimitDecision {
    const observedNowMs = this.now();
    // Clamp backwards clock movement instead of letting it lower the fixed
    // window boundary and reset exhausted buckets. The production clock is
    // monotonic; this guard also keeps injected/test clocks fail-closed.
    const nowMs = Math.max(observedNowMs, this.lastNowMs ?? observedNowMs);
    this.lastNowMs = nowMs;
    const windowStart = Math.floor(nowMs / this.windowMs) * this.windowMs;
    const resetSeconds = Math.max(
      1,
      Math.ceil((windowStart + this.windowMs - nowMs) / 1000),
    );
    let entry = this.entries.get(key);
    if (!entry) {
      // Expiry cleanup is needed at most once per window. Overflow keys always
      // miss their original key before aggregating, so an unconditional sweep
      // here would scan the whole bounded store on every overflow request.
      if (this.lastPurgedWindowStart !== windowStart) {
        this.purgeExpired(windowStart);
        this.lastPurgedWindowStart = windowStart;
      }
      const regularCapacity = Math.max(0, this.maxKeys - 1);
      const bucketKey =
        this.entries.size < regularCapacity
          ? key
          : FixedWindowRateLimiter.OVERFLOW_KEY;
      entry = this.entries.get(bucketKey);
      if (!entry) {
        entry = { windowStart, count: 0 };
        this.entries.set(bucketKey, entry);
      }
    }
    if (entry.windowStart !== windowStart) {
      entry.windowStart = windowStart;
      entry.count = 0;
    }
    entry.count += 1;
    const allowed = entry.count <= this.limit;
    const remaining = Math.max(0, this.limit - entry.count);
    return { limit: this.limit, remaining, resetSeconds, allowed };
  }

  private purgeExpired(currentWindowStart: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.windowStart < currentWindowStart) this.entries.delete(key);
    }
  }
}

/**
 * Deterministic over-limit response. Emitted before authentication and before
 * the request body has been consumed, so it reuses the shared early-admission
 * connection-close seam (`Connection: close` + socket close) instead of
 * leaving an ambiguous unread upload on a keep-alive socket. The JSON payload
 * never echoes request bytes.
 */
export function writeRateLimited(
  res: http.ServerResponse,
  decision: RateLimitDecision,
): void {
  writeEarlyAdmissionRejection(
    res,
    429,
    {
      'Retry-After': String(decision.resetSeconds),
      'RateLimit-Limit': String(decision.limit),
      'RateLimit-Remaining': '0',
      'RateLimit-Reset': String(decision.resetSeconds),
    },
    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Rate limit exceeded',
        data: { retryAfterSeconds: decision.resetSeconds },
      },
      id: null,
    }),
  );
}
