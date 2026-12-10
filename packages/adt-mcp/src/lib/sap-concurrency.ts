/**
 * Layer-3 SAP-bound concurrency configuration and composition.
 *
 * This is backend protection by FIFO queueing, not a rejection quota. It is
 * intentionally separate from the Layer-1 HTTP edge and Layer-2 per-principal
 * rate limiters.
 */
import { SapRequestSemaphore } from '@abapify/adt-client';

export const DEFAULT_SAP_MAX_CONCURRENT_REQUESTS = 10;
export const SAP_MAX_CONCURRENT_REQUESTS_CEILING = 1000;

export interface SapMaxConcurrentRequestsConfigInput {
  /** Embedded-programmatic numeric option; highest precedence when present. */
  serverOption?: number;
  /** Raw CLI flag value; wins over the environment when present. */
  cliValue?: string;
  /** Environment value; used only when neither higher-precedence value exists. */
  envValue?: string;
}

function parseSapMaxConcurrentRequests(
  value: number | string,
  source: string,
): number {
  let limit: number;
  if (typeof value === 'number') {
    limit = value;
  } else {
    if (!/^\d+$/u.test(value)) {
      throw new Error(
        `Invalid SAP max concurrent requests from ${source}: expected a base-10 integer between 1 and ${SAP_MAX_CONCURRENT_REQUESTS_CEILING}`,
      );
    }
    limit = Number(value);
  }
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > SAP_MAX_CONCURRENT_REQUESTS_CEILING
  ) {
    throw new Error(
      `Invalid SAP max concurrent requests from ${source}: expected a safe integer between 1 and ${SAP_MAX_CONCURRENT_REQUESTS_CEILING}`,
    );
  }
  return limit;
}

/**
 * Resolve embedded option > CLI flag > environment > default. Only the
 * selected source is parsed, so a higher-precedence valid value is not
 * shadowed by malformed lower-precedence configuration.
 */
export function resolveSapMaxConcurrentRequests(
  input: SapMaxConcurrentRequestsConfigInput = {},
): number {
  if (input.serverOption !== undefined) {
    return parseSapMaxConcurrentRequests(
      input.serverOption,
      'explicit server option',
    );
  }
  if (input.cliValue !== undefined) {
    return parseSapMaxConcurrentRequests(input.cliValue, 'CLI flag');
  }
  if (input.envValue !== undefined) {
    return parseSapMaxConcurrentRequests(
      input.envValue,
      'MCP_SAP_MAX_CONCURRENT_REQUESTS',
    );
  }
  return DEFAULT_SAP_MAX_CONCURRENT_REQUESTS;
}

export interface SapRequestSemaphoreConfigInput extends SapMaxConcurrentRequestsConfigInput {
  /** Advanced embedder-owned shared semaphore. */
  semaphore?: SapRequestSemaphore;
}

/**
 * Resolve or create the shared semaphore for one server composition. Injection
 * plus a numeric option is ambiguous because both claim ownership of the same
 * operational setting.
 */
export function resolveSapRequestSemaphore(
  input: SapRequestSemaphoreConfigInput = {},
): SapRequestSemaphore {
  if (input.semaphore && input.serverOption !== undefined) {
    throw new Error(
      'Invalid SAP concurrency configuration: sapRequestSemaphore and sapMaxConcurrentRequests are ambiguous together',
    );
  }
  if (input.semaphore) return input.semaphore;
  return new SapRequestSemaphore(resolveSapMaxConcurrentRequests(input));
}
