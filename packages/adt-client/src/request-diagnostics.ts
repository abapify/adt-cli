/**
 * Credential-safe request/response diagnostics.
 *
 * Hooks and plugins intentionally receive exact materialized URLs. These
 * helpers are only for logs and error diagnostics, where credentials must not
 * appear in either userinfo or credential-like query parameters.
 */

const SENSITIVE_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'x-csrf-token',
  'authorization',
  'proxy-authorization',
]);

const SENSITIVE_QUERY_PARAMETERS = new Set([
  'access_token',
  'refresh_token',
  'id_token',
  'token',
  'api_key',
  'apikey',
  'key',
  'client_secret',
  'password',
  'secret',
  'authorization',
  'auth',
  'jwt',
  'signature',
  'sig',
  'code',
  'sas',
  'shared_access_signature',
]);

function isSensitiveQueryParameter(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    SENSITIVE_QUERY_PARAMETERS.has(lower) ||
    lower.endsWith('_token') ||
    lower.endsWith('-token') ||
    lower.endsWith('_key')
  );
}

/** URL form safe for diagnostics: credentials never appear in logs/errors. */
export function diagnosticUrl(url: URL): string {
  const redacted = new URL(url.toString());
  redacted.username = '';
  redacted.password = '';
  for (const name of new Set(redacted.searchParams.keys())) {
    if (isSensitiveQueryParameter(name)) {
      redacted.searchParams.set(name, '[redacted]');
    }
  }
  return redacted.toString();
}

/** Redact credentials from an already-materialized absolute URL for logging. */
export function diagnosticUrlString(url: string): string {
  return diagnosticUrl(new URL(url));
}

/** Response headers safe for debug logs: values of credentials stay hidden. */
export function responseHeadersForLog(
  response: Response,
): Record<string, string> {
  return Object.fromEntries(
    Array.from(response.headers.entries(), ([name, value]) => [
      name,
      SENSITIVE_RESPONSE_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value,
    ]),
  );
}
