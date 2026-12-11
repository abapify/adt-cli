/**
 * Explicit MCP tool-surface configuration.
 */

import { MCP_TOOL_SCOPE_CATALOGUE } from './tools/scope-catalogue';

export const MCP_TOOL_SURFACE_MODES = [
  'full',
  'facade',
  'both',
  'hyperfocused',
] as const;

/** Canonical intent-based facade operation identities. */
export const MCP_CANONICAL_FACADE_TOOL_NAMES = [
  'sap_admin',
  'sap_read',
  'sap_search',
  'sap_navigate',
  'sap_quality',
  'sap_activate',
  'sap_write',
  'sap_transport',
] as const;

const canonicalFacadeToolNames: ReadonlySet<string> = new Set(
  MCP_CANONICAL_FACADE_TOOL_NAMES,
);

export type McpToolSurface = (typeof MCP_TOOL_SURFACE_MODES)[number];

/**
 * Exact active-surface membership for one catalogued MCP operation identity.
 * Unknown operations are not served by any production surface; callers that
 * need typo validation must still validate the static catalogue first.
 */
export function isMcpOperationServedBySurface(
  operation: string,
  surface: McpToolSurface,
): boolean {
  if (!Object.hasOwn(MCP_TOOL_SCOPE_CATALOGUE, operation)) return false;
  const isFacadeOperation = canonicalFacadeToolNames.has(operation);
  if (surface === 'both') return true;
  if (surface === 'hyperfocused') return isFacadeOperation;
  return surface === 'facade' ? isFacadeOperation : !isFacadeOperation;
}

/** Deterministic surfaces that can serve a catalogued operation identity. */
export function mcpSurfacesServingOperation(
  operation: string,
): readonly McpToolSurface[] {
  return MCP_TOOL_SURFACE_MODES.filter((surface) =>
    isMcpOperationServedBySurface(operation, surface),
  );
}

export class McpToolSurfaceConfigError extends Error {
  constructor(value: unknown, source: string) {
    super(
      `Invalid MCP tool surface ${JSON.stringify(value)} from ${source}; expected one of: ${MCP_TOOL_SURFACE_MODES.join(', ')}`,
    );
    this.name = 'McpToolSurfaceConfigError';
  }
}

function parseSurface(value: unknown, source: string): McpToolSurface {
  if (
    typeof value === 'string' &&
    (MCP_TOOL_SURFACE_MODES as readonly string[]).includes(value)
  ) {
    return value as McpToolSurface;
  }
  throw new McpToolSurfaceConfigError(value, source);
}

/**
 * Resolve the surface exactly once for a server. Server options win over the
 * operator environment. The absent default is the canonical intent-based
 * facade surface; `full` remains the explicit advanced fine-grained-only
 * escape hatch, `both` the explicit transitional/debug surface, and
 * `hyperfocused` the explicit one-tool low-discovery-cost surface.
 */
export function resolveMcpToolSurface(
  configured?: unknown,
  envValue: string | undefined = process.env.MCP_TOOL_SURFACE,
): McpToolSurface {
  if (configured !== undefined) {
    return parseSurface(configured, 'server options');
  }
  if (envValue !== undefined) {
    return parseSurface(envValue, 'MCP_TOOL_SURFACE');
  }
  return 'facade';
}
