import { findWriteSafetyOperations } from './inventory';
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

/** Find every exact surface/operation/action binding for an invocation. */
export function findExactInventoryMatches(
  invocation: WriteSafetyOperationInvocation,
): readonly ExactInventoryMatch[] {
  return findWriteSafetyOperations(
    invocation.surface,
    invocation.operation,
    invocation.action,
  ).flatMap((entry) => {
    const binding = entry.surfaceBindings.find((candidate) =>
      matchesInvocationBinding(candidate, invocation),
    );
    return binding ? [{ entry, binding }] : [];
  });
}

/** Find the first exact binding in stable inventory order. */
export function findExactInventoryMatch(
  invocation: WriteSafetyOperationInvocation,
): ExactInventoryMatch | undefined {
  return findExactInventoryMatches(invocation)[0];
}
