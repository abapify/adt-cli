/**
 * Baseline browser/security response headers for the MCP Streamable HTTP API.
 */
import http from 'node:http';

/**
 * Baseline browser/security headers for this JSON/SSE API.
 *
 * HSTS is deliberately direct-TLS-only. Although user agents ignore HSTS
 * received over plaintext, HSTS is an origin-wide deployment promise and this
 * embedded handler cannot know the public scheme or whether a TLS-terminating
 * proxy also serves other plaintext routes on that origin. A proxy that knows
 * the public HTTPS boundary can add HSTS there; this adapter must not infer
 * that policy from an internal plaintext socket.
 */
export function applySecurityHeaders(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'",
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if ((req.socket as { encrypted?: boolean }).encrypted === true) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  }
}
