import {
  parseWriteSafetyDenyAction,
  type ResolvedWriteSafetyPolicy,
} from '@abapify/adt-services';
import {
  isMcpOperationServedBySurface,
  mcpSurfacesServingOperation,
  type McpToolSurface,
} from './tool-surface';
import { McpWriteSafetyConfigError } from './write-safety-config-error';

/**
 * Production-composition validation for exact deny-action operation identity.
 * The caller must resolve/validate the policy first; this seam adds only the
 * active MCP surface membership contract and intentionally does not alter
 * grammar, action matching, enforcement, or discovery projection semantics.
 */
export function validateMcpWriteSafetyPolicyForSurface(
  policy: ResolvedWriteSafetyPolicy,
  toolSurface: McpToolSurface,
): void {
  for (const rule of policy.denyActions) {
    const matcher = parseWriteSafetyDenyAction(rule);
    if (isMcpOperationServedBySurface(matcher.operation, toolSurface)) {
      continue;
    }
    const servingSurfaces = mcpSurfacesServingOperation(matcher.operation);
    const surfaceGuidance =
      servingSurfaces.length > 0
        ? `select a surface that serves it (${servingSurfaces.join(' or ')})`
        : 'correct the operation identity';
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions rule ${JSON.stringify(rule)} uses operation ${JSON.stringify(matcher.operation)}, which is not served by active MCP tool surface ${JSON.stringify(toolSurface)}. Remove the rule or ${surfaceGuidance}.`,
    );
  }
}
