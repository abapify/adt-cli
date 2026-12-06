import path from 'node:path';

// Mounted secret operators may use either portable separator in deployment
// configuration. Only an exact `..` path segment is traversal; names such as
// `..token` or `foo..` remain valid file names.
const PATH_TRAVERSAL_SEGMENT = /(?:^|[/\\])\.\.(?:[/\\]|$)/u;

/**
 * Resolve an operator-supplied mounted secret path without confining it to the
 * repository. Absolute mount locations such as `/run/secrets/token` remain
 * valid, while explicit traversal is rejected before path resolution.
 */
export function resolveMountedSecretPath(
  secretFile: string,
  description: string,
): string {
  if (PATH_TRAVERSAL_SEGMENT.test(secretFile)) {
    throw new Error(`${description} must not contain path traversal segments`);
  }
  return path.resolve(secretFile);
}
