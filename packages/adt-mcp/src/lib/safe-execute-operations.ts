/**
 * Shared safe-execute operation/surface identities.
 *
 * `run_unit_tests` is the signed operation identity for both the fine-grained
 * MCP tool and the quality-facade `unit_tests` action. Keeping that identity
 * explicit prevents AUnit grants from being confused with ATC grants while
 * still requiring the signed credential to name exactly one public surface.
 */
export const SAFE_EXECUTE_OPERATION_SURFACE_NAMES = {
  atc_run: ['atc_run', 'sap_quality'],
  run_unit_tests: ['run_unit_tests', 'sap_quality'],
} as const;

export type SafeExecuteOperationId =
  keyof typeof SAFE_EXECUTE_OPERATION_SURFACE_NAMES;

export function isSafeExecuteOperationId(
  value: unknown,
): value is SafeExecuteOperationId {
  return value === 'atc_run' || value === 'run_unit_tests';
}

export function isSafeExecuteSurfaceForOperation(
  surfaceName: string,
  operationId: SafeExecuteOperationId,
): boolean {
  return (
    SAFE_EXECUTE_OPERATION_SURFACE_NAMES[operationId] as readonly string[]
  ).includes(surfaceName);
}
