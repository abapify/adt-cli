import {
  parseWriteSafetyDenyAction,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import {
  isMcpOperationServedBySurface,
  mcpSurfacesServingOperation,
  type McpToolSurface,
} from './tool-surface';
import { resolveMcpWriteSafetyPolicy } from './write-safety-config';
import { McpWriteSafetyConfigError } from './write-safety-config-error';

/**
 * Production-composition validation for exact deny-action operation identity.
 * The helper resolves and catalogue-validates policy input itself so direct
 * callers cannot bypass static validation; passing an already resolved policy
 * is deterministic and idempotent. It intentionally does not alter grammar,
 * action matching, enforcement, or discovery projection semantics.
 */
export function validateMcpWriteSafetyPolicyForSurface(
  policy: WriteSafetyPolicy,
  toolSurface: McpToolSurface,
): void {
  const resolvedPolicy = resolveMcpWriteSafetyPolicy(policy);
  for (const rule of resolvedPolicy.denyActions) {
    const matcher = parseWriteSafetyDenyAction(rule);
    if (isMcpOperationServedBySurface(matcher.operation, toolSurface)) {
      continue;
    }
    const servingSurfaces = mcpSurfacesServingOperation(matcher.operation);
    const surfaceGuidance = `select a surface that serves it (${servingSurfaces.join(' or ')})`;
    throw new McpWriteSafetyConfigError(
      `MCP write-safety denyActions rule ${JSON.stringify(rule)} uses operation ${JSON.stringify(matcher.operation)}, which is not served by active MCP tool surface ${JSON.stringify(toolSurface)}. Remove the rule or ${surfaceGuidance}.`,
    );
  }
}
