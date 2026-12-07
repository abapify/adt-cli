import { findWriteSafetyBinding } from './inventory';
import type { WriteSafetyOperationInvocation } from './policy-types';
import type {
  WriteSafetyInventoryEntry,
  WriteSafetySurfaceBinding,
} from './types';

export interface ExactInventoryMatch {
  readonly entry: WriteSafetyInventoryEntry;
  readonly binding: WriteSafetySurfaceBinding;
}

const matchesInvocationBinding = (
  binding: WriteSafetySurfaceBinding,
  invocation: WriteSafetyOperationInvocation,
): boolean =>
  binding.surface === invocation.surface &&
  binding.operation === invocation.operation &&
  binding.action === invocation.action;

/** Find the exact surface/operation/action binding for an invocation. */
export function findExactInventoryMatch(
  invocation: WriteSafetyOperationInvocation,
): ExactInventoryMatch | undefined {
  const entry = findWriteSafetyBinding(
    invocation.surface,
    invocation.operation,
    invocation.action,
  );
  if (!entry) return undefined;

  const binding = entry.surfaceBindings.find((candidate) =>
    matchesInvocationBinding(candidate, invocation),
  );
  return binding ? { entry, binding } : undefined;
}
