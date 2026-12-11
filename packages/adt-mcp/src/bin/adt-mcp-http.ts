#!/usr/bin/env node
/**
 * adt-mcp-http — Streamable HTTP entry-point for the MCP server.
 *
 * Usage:
 *   adt-mcp-http [--port 3000] [--host 127.0.0.1] [--ttl 1800000]
 *                [--auth-token <value>] [--trust-forwarded-auth]
 *                [--cors-origin <origin>]...
 *
 * Environment:
 *   MCP_PORT              Listen port (default 3000).
 *   MCP_HOST              Bind address (default 127.0.0.1).
 *   MCP_ALLOWED_HOSTS     Comma-separated additional hostnames for the
 *                         Host-header allowlist.
 *   MCP_AUTH_TOKEN        Bearer token. Implies --auth-mode=bearer.
 *   TRUST_FORWARDED_AUTH  Set to "1" / "true" to enable reverse-proxy
 *                         (x-forwarded-user) trust mode.
 *   MCP_CORS_ORIGIN       Comma-separated CORS allow-list.
 *   MCP_TOOL_SURFACE      full/facade/both/hyperfocused. Default facade; --tool-surface wins.
 *   MCP_MAX_REQUEST_BODY_BYTES
 *                         Maximum uncompressed MCP JSON body in bytes
 *                         (default 102400, maximum 16777216).
 *   MCP_HTTP_RATE_LIMIT_PER_MINUTE
 *                         Per-client-IP edge rate limit for /mcp traffic
 *                         (default 600, 0 disables, maximum 1000000).
 *   MCP_USER_RATE_LIMIT_PER_MINUTE
 *                         Optional per-authenticated-principal MCP tool-call
 *                         quota (default 0/disabled, maximum 1000000).
 *   MCP_SAP_MAX_CONCURRENT_REQUESTS
 *                         Shared FIFO SAP-bound concurrency limit (default 10,
 *                         maximum 1000). Excess SAP work queues; zero invalid.
 *   MCP_TRUST_PROXY       Set to "1" / "true" to key the rate limiter on the
 *                         leftmost X-Forwarded-For entry. Only valid behind a
 *                         proxy that strips client-supplied forwarding headers.
 *   SAP_SYSTEMS_JSON      Inline multi-system config as JSON.
 *   SAP_SYSTEMS_FILE      Path to a multi-system config JSON file.
 *   ADT_CONFIG_FILE       Path to adt.config.ts/json. When set, system
 *                         definitions are loaded from adt-config instead
 *                         of SAP_SYSTEMS_JSON / SAP_SYSTEMS_FILE.
 *   MCP_WRITE_SAFETY_*    Write-safety posture. Default is read-only-safe;
 *                         MCP_WRITE_SAFETY_ALLOW_WRITES=1 is the explicit
 *                         general write opt-in. See README for risk gates
 *                         and scope restrictions.
 */

import {
  resolveMaxRequestBodyBytes,
  resolveMcpHttpRateLimitPerMinute,
  resolveMcpUserRateLimitPerMinute,
  startHttpServer,
  type HttpServerOptions,
} from '../lib/http/server.js';
import { resolveMcpHttpTrustProxy } from '../lib/http/rate-limit.js';
import type { OAuthOptions } from '../lib/http/oauth.js';
import type { MultiSystemConfig } from '../lib/http/multi-system.js';
import { loadAdtConfigMultiSystem } from '../lib/http/adt-config-loader.js';
import { resolveMcpToolSurface } from '../lib/tool-surface';
import { resolveSapMaxConcurrentRequests } from '../lib/sap-concurrency';

type AuthMode = 'none' | 'bearer' | 'proxy' | 'oauth';

interface ParsedArgs {
  port?: number;
  host?: string;
  ttlMs?: number;
  allowedHosts?: string[];
  authToken?: string;
  authMode?: AuthMode;
  trustForwardedAuth?: boolean;
  allowedOrigins?: string[];
  oauthIssuer?: string;
  oauthAudience?: string[];
  oauthJwksUri?: string;
  oauthRequiredScopes?: string[];
  oauthUserClaim?: string;
  adtConfigFile?: string;
  tlsCert?: string;
  tlsKey?: string;
  toolSurface?: string;
  writeSafetyAuditLog?: string;
  maxRequestBodyBytes?: string;
  httpRateLimitPerMinute?: string;
  userRateLimitPerMinute?: string;
  sapMaxConcurrentRequests?: string;
  trustProxy?: boolean;
}

type FlagHandler = (out: ParsedArgs, next: () => string) => void;

function setNumber(key: 'port' | 'ttlMs'): FlagHandler {
  return (out, next) => {
    const v = Number(next());
    if (Number.isFinite(v)) out[key] = v;
  };
}

function setString(
  key:
    | 'oauthIssuer'
    | 'oauthJwksUri'
    | 'oauthUserClaim'
    | 'adtConfigFile'
    | 'tlsCert'
    | 'tlsKey',
): FlagHandler {
  return (out, next) => {
    const v = next();
    if (v) out[key] = v;
  };
}

function appendValue(key: 'allowedHosts' | 'allowedOrigins'): FlagHandler {
  return (out, next) => {
    const v = next();
    if (v) {
      const list = (out[key] ??= []);
      list.push(v);
    }
  };
}

function appendCsv(key: 'oauthAudience' | 'oauthRequiredScopes'): FlagHandler {
  return (out, next) => {
    const v = next();
    if (v) {
      const list = (out[key] ??= []);
      list.push(...parseCsvEnv(v));
    }
  };
}

function printUsage(): void {
  process.stdout.write(
    'Usage: adt-mcp-http [--port N] [--host HOST] [--ttl MS]\n' +
      '                    [--allowed-host H ...]\n' +
      '                    [--auth-token TOKEN | --auth-mode MODE]\n' +
      '                    [--trust-forwarded-auth]\n' +
      '                    [--oauth-issuer URL] [--oauth-audience VAL]\n' +
      '                    [--oauth-jwks-uri URL]\n' +
      '                    [--oauth-required-scope SCOPE]\n' +
      '                    [--oauth-user-claim NAME]\n' +
      '                    [--cors-origin ORIGIN ...]\n' +
      '                    [--adt-config PATH]\n' +
      '                    [--tool-surface full|facade|both|hyperfocused]\n' +
      '                    (default facade; MCP_TOOL_SURFACE applies when the flag is absent)\n' +
      '                    [--write-safety-audit-log ABSOLUTE_PATH]\n' +
      '                    [--tls-cert PATH] [--tls-key PATH]\n' +
      '                    [--max-request-body-bytes BYTES]\n' +
      '                    [--http-rate-limit-per-minute N] [--trust-proxy]\n' +
      '                    [--user-rate-limit-per-minute N]\n' +
      '                    [--sap-max-concurrent-requests N]\n' +
      '\n' +
      'Audit env: ADT_WRITE_SAFETY_AUDIT_LOG=/absolute/path enables the local JSONL\n' +
      'write-safety audit sink (disabled by default). The CLI flag wins when set.\n' +
      'Body limit env: MCP_MAX_REQUEST_BODY_BYTES (default 102400, max 16777216);\n' +
      '--max-request-body-bytes wins. Invalid explicit values fail startup.\n' +
      'Rate limit env: MCP_HTTP_RATE_LIMIT_PER_MINUTE (default 600 per client IP,\n' +
      '0 disables, max 1000000); --http-rate-limit-per-minute wins. Invalid values\n' +
      'fail startup. --trust-proxy / MCP_TRUST_PROXY=1 keys the limiter on the\n' +
      'leftmost X-Forwarded-For entry — only valid behind a proxy that strips\n' +
      'client-supplied forwarding headers.\n' +
      'User quota env: MCP_USER_RATE_LIMIT_PER_MINUTE (default 0/disabled, max\n' +
      '1000000); --user-rate-limit-per-minute wins. Invalid values fail startup.\n' +
      'SAP concurrency env: MCP_SAP_MAX_CONCURRENT_REQUESTS (default 10, max\n' +
      '1000); --sap-max-concurrent-requests wins. Excess SAP work queues FIFO;\n' +
      'zero is invalid. Invalid values fail startup.\n' +
      'Write safety env: default read-only-safe. Set MCP_WRITE_SAFETY_ALLOW_WRITES=1\n' +
      'to opt in to ordinary writes; activation/transport/destructive/external gates\n' +
      'remain separate MCP_WRITE_SAFETY_ALLOW_* switches. See package README.\n',
  );
  process.exit(0);
}

const FLAG_HANDLERS = new Map<string, FlagHandler>([
  ['--port', setNumber('port')],
  ['-p', setNumber('port')],
  [
    '--host',
    (out, next) => {
      out.host = next();
    },
  ],
  [
    '-H',
    (out, next) => {
      out.host = next();
    },
  ],
  ['--ttl', setNumber('ttlMs')],
  ['--allowed-host', appendValue('allowedHosts')],
  [
    '--auth-token',
    (out, next) => {
      const v = next();
      if (v) {
        out.authToken = v;
        out.authMode = 'bearer';
      }
    },
  ],
  [
    '--auth-mode',
    (out, next) => {
      const v = next();
      if (v === 'none' || v === 'bearer' || v === 'proxy' || v === 'oauth') {
        out.authMode = v;
      }
    },
  ],
  [
    '--trust-forwarded-auth',
    (out) => {
      out.trustForwardedAuth = true;
      out.authMode = 'proxy';
    },
  ],
  ['--oauth-issuer', setString('oauthIssuer')],
  ['--oauth-audience', appendCsv('oauthAudience')],
  ['--oauth-jwks-uri', setString('oauthJwksUri')],
  ['--oauth-required-scope', appendCsv('oauthRequiredScopes')],
  ['--oauth-user-claim', setString('oauthUserClaim')],
  ['--cors-origin', appendValue('allowedOrigins')],
  ['--adt-config', setString('adtConfigFile')],
  [
    '--tool-surface',
    (out, next) => {
      // A missing or empty explicit value must fail surface validation rather
      // than silently falling back to the environment/default surface.
      out.toolSurface = next() ?? '';
    },
  ],
  [
    '--write-safety-audit-log',
    (out, next) => {
      // Preserve an explicit empty value so shared audit validation fails fast.
      out.writeSafetyAuditLog = next() ?? '';
    },
  ],
  [
    '--max-request-body-bytes',
    (out, next) => {
      // Preserve malformed/empty explicit input so startup validation fails
      // closed instead of silently falling back to the environment/default.
      out.maxRequestBodyBytes = next() ?? '';
    },
  ],
  [
    '--http-rate-limit-per-minute',
    (out, next) => {
      // Preserve malformed/empty explicit input so startup validation fails
      // closed instead of silently falling back to the environment/default.
      out.httpRateLimitPerMinute = next() ?? '';
    },
  ],
  [
    '--user-rate-limit-per-minute',
    (out, next) => {
      // Preserve malformed/empty explicit input so startup validation fails
      // closed instead of silently falling back to the environment/default.
      out.userRateLimitPerMinute = next() ?? '';
    },
  ],
  [
    '--sap-max-concurrent-requests',
    (out, next) => {
      // Preserve malformed/empty explicit input so startup validation fails
      // closed instead of silently falling back to the environment/default.
      out.sapMaxConcurrentRequests = next() ?? '';
    },
  ],
  [
    '--trust-proxy',
    (out) => {
      out.trustProxy = true;
    },
  ],
  ['--tls-cert', setString('tlsCert')],
  ['--tls-key', setString('tlsKey')],
  ['--help', printUsage],
  ['-h', printUsage],
]);

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const handler = FLAG_HANDLERS.get(argv[i]);
    // Unknown flag — ignore for forward compatibility.
    if (handler === undefined) continue;
    if (typeof handler !== 'function') continue;
    handler(out, () => argv[++i]);
  }
  return out;
}

function isTruthyEnv(v: string | undefined): boolean {
  if (!v) return false;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

function parseCsvEnv(v: string | undefined): string[] {
  if (!v) return [];
  return v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

interface OAuthSettings {
  readonly issuer: string | undefined;
  readonly audience: string[] | undefined;
  readonly jwksUri: string | undefined;
  readonly requiredScopes: string[] | undefined;
  readonly userClaim: string | undefined;
}

// OAuth config — CLI wins, env fills the gaps.
function resolveOAuthSettings(args: ParsedArgs): OAuthSettings {
  return {
    issuer: args.oauthIssuer ?? process.env.OAUTH_ISSUER,
    audience: args.oauthAudience ?? parseCsvEnv(process.env.OAUTH_AUDIENCE),
    jwksUri: args.oauthJwksUri ?? process.env.OAUTH_JWKS_URI,
    requiredScopes:
      args.oauthRequiredScopes ??
      parseCsvEnv(process.env.OAUTH_REQUIRED_SCOPES),
    userClaim: args.oauthUserClaim ?? process.env.OAUTH_USER_CLAIM,
  };
}

function computeAuthMode(
  args: ParsedArgs,
  authToken: string | undefined,
  envTrustForwarded: boolean,
): AuthMode {
  let authMode: AuthMode = args.authMode ?? 'none';
  if (authToken && authMode === 'none') authMode = 'bearer';
  // TRUST_FORWARDED_AUTH (env or flag) may only promote a still-unset
  // `authMode` to 'proxy'. An explicit --auth-mode (e.g. oauth) must never
  // be silently downgraded by a stale env var — that would bypass JWT
  // validation. The explicit --trust-forwarded-auth CLI flag also requires
  // authMode to currently be 'none' to win, preserving the "most specific
  // intent wins, never silently weaken" rule.
  if ((args.trustForwardedAuth || envTrustForwarded) && authMode === 'none') {
    authMode = 'proxy';
  }
  return authMode;
}

function assertAuthConfig(
  authMode: AuthMode,
  authToken: string | undefined,
  oauthIssuer: string | undefined,
): void {
  // Startup sanity check: bearer mode without a token cannot work.
  if (authMode === 'bearer' && (!authToken || authToken.length === 0)) {
    process.stderr.write(
      '[adt-mcp-http] fatal: MCP_AUTH_TOKEN (or --auth-token) required when --auth-mode=bearer\n',
    );
    process.exit(1);
  }

  // Startup sanity check: oauth mode requires at least an issuer.
  if (authMode === 'oauth' && (!oauthIssuer || oauthIssuer.length === 0)) {
    process.stderr.write(
      '[adt-mcp-http] fatal: --oauth-issuer (or OAUTH_ISSUER) required when --auth-mode=oauth\n',
    );
    process.exit(1);
  }
}

function buildOAuthOptions(oauth: OAuthSettings): OAuthOptions {
  const singleAudience =
    oauth.audience?.length === 1 ? oauth.audience[0] : oauth.audience;
  return {
    issuer: oauth.issuer as string,
    audience:
      oauth.audience && oauth.audience.length > 0 ? singleAudience : undefined,
    jwksUri: oauth.jwksUri,
    requiredScopes:
      oauth.requiredScopes && oauth.requiredScopes.length > 0
        ? oauth.requiredScopes
        : undefined,
    userClaim: oauth.userClaim,
  };
}

function warnInsecureBinding(authMode: AuthMode, host: string): void {
  const isLoopback =
    host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (authMode === 'none' && !isLoopback) {
    process.stderr.write(
      `[adt-mcp-http] WARN: auth disabled and bound to non-loopback host '${host}' — ` +
        'anyone with network access can use the server. ' +
        'Set MCP_AUTH_TOKEN or TRUST_FORWARDED_AUTH=1 before exposing.\n',
    );
  }
  if (authMode === 'proxy' && !isLoopback) {
    process.stderr.write(
      `[adt-mcp-http] WARN: TRUST_FORWARDED_AUTH enabled on non-loopback host '${host}' — ` +
        'x-forwarded-user is trusted unconditionally. ' +
        'Only use this mode behind a reverse proxy that strips these headers from untrusted input.\n',
    );
  }
}

function logOAuthEnabled(oauthOptions: OAuthOptions): void {
  const audDisplay = Array.isArray(oauthOptions.audience)
    ? oauthOptions.audience.join(',')
    : (oauthOptions.audience ?? '<any>');
  const scopesDisplay = oauthOptions.requiredScopes?.length
    ? oauthOptions.requiredScopes.join(',')
    : '<none>';
  process.stderr.write(
    `[adt-mcp-http] OAuth validation enabled: issuer=${oauthOptions.issuer} audience=${audDisplay} scopes=${scopesDisplay}\n`,
  );
}

function writeSafetyAuditLogOption(
  path: string | undefined,
): Partial<Pick<HttpServerOptions, 'writeSafetyAuditLogPath'>> {
  if (path === undefined) return {};
  return { writeSafetyAuditLogPath: path };
}

interface HttpAdmissionSettings {
  readonly maxRequestBodyBytes: number;
  readonly mcpHttpRateLimitPerMinute: number;
  readonly mcpUserRateLimitPerMinute: number;
  readonly sapMaxConcurrentRequests: number;
  readonly trustProxy: boolean;
}

function resolveHttpAdmissionSettings(args: ParsedArgs): HttpAdmissionSettings {
  const maxRequestBodyBytes = resolveMaxRequestBodyBytes({
    cliValue: args.maxRequestBodyBytes,
    envValue: process.env.MCP_MAX_REQUEST_BODY_BYTES,
  });
  const mcpHttpRateLimitPerMinute = resolveMcpHttpRateLimitPerMinute({
    cliValue: args.httpRateLimitPerMinute,
    envValue: process.env.MCP_HTTP_RATE_LIMIT_PER_MINUTE,
  });
  const mcpUserRateLimitPerMinute = resolveMcpUserRateLimitPerMinute({
    cliValue: args.userRateLimitPerMinute,
    envValue: process.env.MCP_USER_RATE_LIMIT_PER_MINUTE,
  });
  const sapMaxConcurrentRequests = resolveSapMaxConcurrentRequests({
    cliValue: args.sapMaxConcurrentRequests,
    envValue: process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS,
  });
  const trustProxy = resolveMcpHttpTrustProxy({
    explicitValue: args.trustProxy,
    envValue: process.env.MCP_TRUST_PROXY,
  });
  if (trustProxy) {
    process.stderr.write(
      '[adt-mcp-http] WARN: --trust-proxy enabled — the edge rate limiter keys on the leftmost\n' +
        'X-Forwarded-For entry. This is only safe behind a proxy that strips client-supplied\n' +
        'forwarding headers; otherwise clients can rotate keys and bypass the rate limit.\n',
    );
  }
  return {
    maxRequestBodyBytes,
    mcpHttpRateLimitPerMinute,
    mcpUserRateLimitPerMinute,
    sapMaxConcurrentRequests,
    trustProxy,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const envAllowed = parseCsvEnv(process.env.MCP_ALLOWED_HOSTS);
  const envCorsOrigins = parseCsvEnv(process.env.MCP_CORS_ORIGIN);
  const envTrustForwarded = isTruthyEnv(process.env.TRUST_FORWARDED_AUTH);

  // CLI flag takes precedence over env. Env MCP_AUTH_TOKEN is used when
  // the flag is absent.
  const authToken = args.authToken ?? process.env.MCP_AUTH_TOKEN;

  const oauth = resolveOAuthSettings(args);
  let authMode = computeAuthMode(args, authToken, envTrustForwarded);
  if (authMode === 'none' && oauth.issuer) {
    // If user supplied OAuth config without explicit --auth-mode, assume
    // they meant oauth. Explicit --auth-mode always wins.
    authMode = 'oauth';
  }

  assertAuthConfig(authMode, authToken, oauth.issuer);

  const oauthOptions =
    authMode === 'oauth' && oauth.issuer ? buildOAuthOptions(oauth) : undefined;

  const admissionSettings = resolveHttpAdmissionSettings(args);

  const host = args.host ?? process.env.MCP_HOST ?? '127.0.0.1';
  warnInsecureBinding(authMode, host);

  const adtConfigFile = args.adtConfigFile ?? process.env.ADT_CONFIG_FILE;
  let multiSystem: MultiSystemConfig | undefined;
  if (adtConfigFile) {
    process.stderr.write(
      `[adt-mcp-http] loading system registry from adt-config: ${adtConfigFile}\n`,
    );
    multiSystem = await loadAdtConfigMultiSystem(adtConfigFile);
  }

  const running = await startHttpServer({
    ...(multiSystem ? { multiSystem } : {}),
    port: args.port,
    host: args.host,
    ttlMs: args.ttlMs,
    allowedHosts: [...(args.allowedHosts ?? []), ...envAllowed],
    authMode,
    authToken,
    trustForwardedAuth: args.trustForwardedAuth || envTrustForwarded,
    oauth: oauthOptions,
    allowedOrigins: [...(args.allowedOrigins ?? []), ...envCorsOrigins],
    tlsCert: args.tlsCert,
    tlsKey: args.tlsKey,
    ...admissionSettings,
    ...writeSafetyAuditLogOption(args.writeSafetyAuditLog),
    toolSurface: resolveMcpToolSurface(args.toolSurface),
  });

  if (authMode === 'oauth' && oauthOptions) {
    logOAuthEnabled(oauthOptions);
  }

  const shutdown = async (signal: string): Promise<void> => {
    process.stderr.write(`[adt-mcp-http] received ${signal}, shutting down\n`);
    try {
      await running.close();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

try {
  await main();
} catch (err) {
  process.stderr.write(
    `[adt-mcp-http] fatal: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
  );
  process.exit(1);
}
