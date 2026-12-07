/**
 * Process-local pre-dispatch request hooks for the shared ADT adapter.
 *
 * Hooks are intentionally generic transport seams. Policy code decides whether
 * the current async execution is in scope; no hook is inherently globally
 * trusted to inspect credentials or payload material.
 */

import type { HttpRequestOptions } from '@abapify/adt-contracts';

/**
 * Pre-dispatch request guard. Guards inspect request options and throw to stop
 * dispatch; they must not mutate or transform the request.
 */
export type AdtBeforeRequestHook = (
  options: HttpRequestOptions,
) => void | Promise<void>;

const globalBeforeRequestHooks: AdtBeforeRequestHook[] = [];

/**
 * Register a pre-dispatch hook for every shared ADT adapter. Registration is
 * idempotent for the same function and returns a release function primarily
 * for isolated tests.
 */
export function registerAdtBeforeRequestHook(
  hook: AdtBeforeRequestHook,
): () => void {
  if (globalBeforeRequestHooks.includes(hook)) return () => undefined;
  globalBeforeRequestHooks.push(hook);
  return () => {
    const index = globalBeforeRequestHooks.indexOf(hook);
    if (index >= 0) globalBeforeRequestHooks.splice(index, 1);
  };
}

/** Apply process-local guards before CSRF/session mutation or network dispatch. */
export async function applyAdtBeforeRequestHooks(
  options: HttpRequestOptions,
): Promise<HttpRequestOptions> {
  for (const hook of [...globalBeforeRequestHooks]) {
    await hook(options);
  }
  return options;
}
