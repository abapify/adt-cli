/**
 * Explicit MCP tool-surface configuration.
 */

export const MCP_TOOL_SURFACE_MODES = ['full', 'facade', 'both'] as const;

export type McpToolSurface = (typeof MCP_TOOL_SURFACE_MODES)[number];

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
 * escape hatch and `both` the explicit transitional/debug surface.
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
