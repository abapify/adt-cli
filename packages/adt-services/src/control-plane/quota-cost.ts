import { deriveInputEffects } from '../write-safety/policy-input-effects';
import { findExactInventoryMatches } from '../write-safety/policy-inventory';
import type { WriteSafetyOperationInvocation } from '../write-safety/policy-types';
import type { ControlPlaneWindowedAccountingDimension } from './quota-runtime-types';
import type { ControlPlaneQuotaPayload } from './types';

export interface ControlPlaneQuotaCostResolution {
  readonly cost?: number;
  readonly indeterminateReason?: string;
}

function compareUtf16(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function inventoryEntryEvidence(
  invocations: readonly WriteSafetyOperationInvocation[],
): {
  readonly ids: readonly string[];
  readonly everyInvocationExact: boolean;
} {
  const ids = new Set<string>();
  let everyInvocationExact = invocations.length > 0;
  for (const invocation of invocations) {
    const matches = findExactInventoryMatches(invocation);
    if (matches.length === 0) everyInvocationExact = false;
    for (const match of matches) ids.add(match.entry.id);
  }
  return {
    ids: [...ids].sort(compareUtf16),
    everyInvocationExact,
  };
}

function quotaCostDimension(
  dimension: ControlPlaneWindowedAccountingDimension,
): ControlPlaneWindowedAccountingDimension {
  if (dimension === 'sap_request_rate') return 'sap_network_start';
  if (dimension === 'mutation_admission') return 'mutation_dispatch';
  return dimension;
}

/** Resolve the dimension-inherent baseline unit or deterministic exact-inventory weighted cost. */
export function resolveControlPlaneInventoryCost(input: {
  readonly invocations: readonly WriteSafetyOperationInvocation[];
  readonly quotaPolicy: ControlPlaneQuotaPayload;
  readonly dimension: ControlPlaneWindowedAccountingDimension;
}): ControlPlaneQuotaCostResolution {
  const inventory = inventoryEntryEvidence(input.invocations);
  const ids = inventory.ids;
  const dimension = quotaCostDimension(input.dimension);
  const weightedForDimension = input.quotaPolicy.weightedCosts.filter(
    (candidate) => candidate.dimension === dimension,
  );
  if (weightedForDimension.length > 0 && !inventory.everyInvocationExact) {
    return {
      indeterminateReason:
        'Weighted cost overrides exist for this dimension, but exact inventory evidence cannot determine whether one applies.',
    };
  }
  if (ids.length === 0) return { cost: 1 };
  const weightedForEntry = (inventoryEntryId: string) =>
    weightedForDimension.find(
      (candidate) => candidate.inventoryEntryId === inventoryEntryId,
    );
  if (!ids.some((inventoryEntryId) => weightedForEntry(inventoryEntryId))) {
    // The dimension-inherent baseline unit does not depend on inventory
    // evidence. Unweighted exact matches therefore do not multiply one surface
    // admission into several baseline units.
    return { cost: 1 };
  }
  // Once weighted semantics are active, composite exact evidence is costed
  // conservatively: every distinct exact entry contributes its explicit
  // weighted cost or one unweighted inventory-backed unit.
  let cost = 0;
  for (const inventoryEntryId of ids) {
    const contribution = weightedForEntry(inventoryEntryId)?.cost ?? 1;
    if (cost > Number.MAX_SAFE_INTEGER - contribution) {
      return {
        indeterminateReason:
          'Weighted composite cost exceeds the safe integer range and cannot be represented exactly.',
      };
    }
    cost += contribution;
  }
  return { cost };
}

function invocationHasMutationRisk(
  invocation: WriteSafetyOperationInvocation,
): boolean | undefined {
  const matches = findExactInventoryMatches(invocation);
  if (matches.length === 0) return undefined;
  return matches.some((match) => {
    const effects = deriveInputEffects(match.entry, invocation.input, [
      match.entry.riskClass,
      ...(match.binding.additionalRiskClasses ?? []),
    ]);
    return effects.riskClasses.some((riskClass) => riskClass !== 'read');
  });
}

/** True when exact inventory/input effects prove mutation relevance; undefined when unknown. */
export function controlPlaneInvocationsAreMutationRelevant(
  invocations: readonly WriteSafetyOperationInvocation[],
): boolean | undefined {
  let sawKnownReadOnly = false;
  let sawUnknown = false;
  for (const invocation of invocations) {
    const mutation = invocationHasMutationRisk(invocation);
    if (mutation === true) return true;
    if (mutation === undefined) sawUnknown = true;
    else sawKnownReadOnly = true;
  }
  if (sawUnknown) return undefined;
  return sawKnownReadOnly ? false : undefined;
}
