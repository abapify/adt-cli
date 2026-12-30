/**
 * Speci REST - Server Generator
 *
 * Creates server-ready route definitions from REST contracts.
 *
 * This is the server-side counterpart of createClient. It walks a contract
 * tree, extracts endpoint definitions (method, path, body schema, response
 * schemas), and returns structured route definitions that can be used to
 * build HTTP servers with any framework (node:http, Express, Hono, etc.).
 *
 * @example
 * ```typescript
 * import { createServer } from '@abapify/speci/rest';
 * import { adtContract } from '@abapify/adt-contracts';
 *
 * const server = createServer(adtContract);
 *
 * // Use with node:http
 * import { createServer as httpCreate } from 'node:http';
 *
 * httpCreate((req, res) => {
 *   const match = server.match(req.method!, req.url!);
 *   if (match) {
 *     // Forward to downstream SAP, handle JSON↔XML conversion, etc.
 *   }
 * });
 * ```
 */

import type { OperationFunction } from '../../core/types';
import type {
  RestEndpointDescriptor,
  ResponseMap,
  Serializable,
} from '../types';
import type { RouteDefinition, ServerRoutes } from './types';

/** Sentinel value used to mark parameter positions in resolved paths */
const PARAM_MARKER = '\x00';

/**
 * Check if a value is a RestEndpointDescriptor (has method and path)
 */
function isEndpointDescriptor(value: unknown): value is RestEndpointDescriptor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'method' in value &&
    'path' in value &&
    'responses' in value
  );
}

/**
 * Check if a schema is Serializable (has parse method)
 */
function isSerializable(schema: unknown): schema is Serializable {
  return (
    typeof schema === 'object' &&
    schema !== null &&
    typeof (schema as any).parse === 'function'
  );
}

/**
 * Walk a contract tree and extract all endpoint descriptors.
 *
 * Calls each operation function with a sentinel value to get the resolved
 * path, then replaces the sentinel with regex capture groups for matching.
 */
function tryExtractEndpoint(
  obj: OperationFunction,
): RestEndpointDescriptor | null {
  try {
    const paramCount = obj.length || 1;
    const sentinelArgs = Array.from({ length: paramCount }, () => PARAM_MARKER);
    const descriptor = obj(...sentinelArgs);
    if (isEndpointDescriptor(descriptor)) {
      return descriptor;
    }
  } catch {
    // Some functions may need different args - skip
  }
  return null;
}

function walkContract(obj: unknown): RestEndpointDescriptor[] {
  if (typeof obj === 'function') {
    const descriptor = tryExtractEndpoint(obj as OperationFunction);
    return descriptor ? [descriptor] : [];
  }

  if (typeof obj === 'object' && obj !== null) {
    return Object.values(obj).flatMap((value) => walkContract(value));
  }

  return [];
}

/** Derive placeholder parameter names (p1, p2, …) from a sentinel-marked path.
 *
 * @example
 * // For path '/users/\x00/posts/\x00' → ['p1', 'p2']
 */
function sentinelParamNames(markerPath: string): string[] {
  const sentinelCount = markerPath.split(PARAM_MARKER).length - 1;

  // Generate parameter names (p1, p2, ... if we don't know the real names)
  return Array.from({ length: sentinelCount }, (_, i) => `p${i + 1}`);
}

/** Replace sentinel markers with `${paramName}` template placeholders. */
function interpolatePathTemplate(
  markerPath: string,
  paramNames: string[],
): string {
  let template = markerPath;
  for (const name of paramNames) {
    template = template.replace(PARAM_MARKER, `\${${name}}`);
  }
  return template;
}

function buildPathInfo(resolvedPath: string): {
  matcher: PathMatcher;
  template: string;
  paramNames: string[];
} {
  // Contract operations may percent-encode the sentinel as part of object-name encoding.
  const markerPath = resolvedPath.replaceAll('%00', PARAM_MARKER);
  const paramNames = sentinelParamNames(markerPath);

  return {
    matcher: compilePathMatcher(markerPath),
    template: interpolatePathTemplate(markerPath, paramNames),
    paramNames,
  };
}

/**
 * A matcher for a compiled route path: returns the captured parameter values
 * for an exact match, or null when the path does not match.
 *
 * Implemented as a plain scanner instead of a dynamically constructed RegExp:
 * a route pattern is always a fixed sequence of literal segments interleaved
 * with single-segment captures, so no non-literal RegExp constructor remains.
 */
type PathMatcher = (path: string) => string[] | null;

function compilePathMatcher(markerPath: string): PathMatcher {
  const literals = markerPath.split(PARAM_MARKER);
  return (path: string) => matchSegments(path, literals, 0, 0, []);
}

/**
 * Match `path` against literal segments interleaved with `[^/]+` captures.
 *
 * Greedy with full backtracking, exploring capture lengths longest-first —
 * the same order the previously compiled `^L0([^/]+)L1…$` regex used, so the
 * first match found and its captures are identical.
 */
function matchSegments(
  path: string,
  literals: string[],
  index: number,
  cursor: number,
  captures: string[],
): string[] | null {
  if (!path.startsWith(literals[index], cursor)) {
    return null;
  }
  const position = cursor + literals[index].length;
  if (index === literals.length - 1) {
    return position === path.length ? captures : null;
  }
  // `[^/]+` never crosses a slash, so its longest possible run ends at the
  // next slash (or the end of the path).
  const slash = path.indexOf('/', position);
  const limit = slash === -1 ? path.length : slash;
  for (let end = limit; end > position; end--) {
    if (path.startsWith(literals[index + 1], end)) {
      const result = matchSegments(path, literals, index + 1, end, [
        ...captures,
        path.slice(position, end),
      ]);
      if (result) {
        return result;
      }
    }
  }
  return null;
}

/** A route definition paired with its compiled path matcher. */
type CompiledRoute = RouteDefinition & { _match: PathMatcher };

/** Return the schema if it is Serializable, otherwise undefined. */
function pickSerializable(schema: unknown): Serializable | undefined {
  return isSerializable(schema) ? schema : undefined;
}

/** Collect the serializable response schemas keyed by numeric status. */
function responseSchemasFrom(
  responses: ResponseMap | undefined,
): Record<number, Serializable> {
  const schemas: Record<number, Serializable> = {};
  if (!responses) {
    return schemas;
  }
  for (const [status, schema] of Object.entries(responses)) {
    const picked = pickSerializable(schema);
    if (picked) {
      schemas[Number(status)] = picked;
    }
  }
  return schemas;
}

function routeFromEndpoint(descriptor: RestEndpointDescriptor): CompiledRoute {
  const resolvedPath = descriptor.path || '';
  const { matcher, template, paramNames } = buildPathInfo(resolvedPath);

  return {
    method: descriptor.method,
    path: resolvedPath,
    pathTemplate: template,
    pathParamNames: paramNames,
    bodySchema: pickSerializable(descriptor.body),
    responseSchemas: responseSchemasFrom(descriptor.responses),
    requestHeaders: descriptor.headers as Record<string, string> | undefined,
    _match: matcher,
  } as CompiledRoute;
}

/** Strip the query string and any configured base path from a request URL. */
function relativeRequestPath(url: string, basePath: string): string {
  const pathname = url.split('?')[0];
  if (basePath && pathname.startsWith(basePath)) {
    return pathname.slice(basePath.length) || '/';
  }
  return pathname;
}

/** Build the params record from a route match's captured parameter values. */
function paramsFromMatch(
  route: RouteDefinition,
  captures: string[],
): Record<string, string> {
  const params: Record<string, string> = {};
  for (let i = 0; i < route.pathParamNames.length; i++) {
    params[route.pathParamNames[i]] = captures[i] || '';
  }
  return params;
}

function matchRoute(
  routes: CompiledRoute[],
  method: string,
  url: string,
  basePath: string,
): { route: RouteDefinition; params: Record<string, string> } | null {
  const relativePath = relativeRequestPath(url, basePath);
  const targetMethod = method.toUpperCase();
  for (const route of routes) {
    if (route.method !== targetMethod) continue;
    const captures = route._match(relativePath);
    if (captures) {
      return { route, params: paramsFromMatch(route, captures) };
    }
  }
  return null;
}

/**
 * Create server-ready route definitions from a REST contract.
 *
 * Walks the contract tree, extracts endpoint definitions, and returns
 * structured route definitions with:
 * - HTTP method and path
 * - Body schema for request conversion (JSON→XML)
 * - Response schemas for response conversion (XML→JSON)
 * - Path parameter extraction
 *
 * @example
 * ```typescript
 * const server = createServer(adtContract);
 *
 * // Match an incoming request
 * const match = server.match('GET', '/sap/bc/adt/cts/transportrequests/DEVK900001');
 * if (match) {
 *   console.log(match.route.method);     // 'GET'
 *   console.log(match.params);           // { p1: 'devk900001' }
 *   console.log(match.route.responseSchemas[200]); // Serializable schema
 * }
 * ```
 */
export function createServer<T extends Record<string, any>>(
  contract: T,
): ServerRoutes {
  const routes: CompiledRoute[] = walkContract(contract).map(routeFromEndpoint);

  return {
    routes,
    match: (method, url, basePath = '') =>
      matchRoute(routes, method, url, basePath),
  };
}
