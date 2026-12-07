import {
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  type WriteSafetyPolicyDecision,
  type WriteSafetyPolicyReasonCode,
} from './policy-types';
import type {
  WriteSafetyInventoryEntry,
  WriteSafetyRiskClass,
  WriteSafetySurfaceBinding,
} from './types';

export interface DecisionFacts {
  readonly matchedEntry?: WriteSafetyInventoryEntry;
  readonly matchedBinding?: WriteSafetySurfaceBinding;
  readonly effectiveRiskClasses: readonly WriteSafetyRiskClass[];
  readonly unknownOperation: boolean;
  readonly inputDependent: boolean;
  readonly mutationSuppressed: boolean;
}

interface DecisionSeed {
  readonly effect: 'allow' | 'deny';
  readonly reasonCode: WriteSafetyPolicyReasonCode;
  readonly reason: string;
}

export function makeDecision(
  seed: DecisionSeed,
  facts: DecisionFacts,
): WriteSafetyPolicyDecision {
  return {
    decision: seed.effect,
    reasonCode: seed.reasonCode,
    reason: seed.reason,
    policyVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    ...(facts.matchedEntry ? { matchedEntry: facts.matchedEntry } : {}),
    ...(facts.matchedBinding ? { matchedBinding: facts.matchedBinding } : {}),
    effectiveRiskClasses: facts.effectiveRiskClasses,
    unknownOperation: facts.unknownOperation,
    inputDependent: facts.inputDependent,
    mutationSuppressed: facts.mutationSuppressed,
  };
}

export const deny = (
  reasonCode: WriteSafetyPolicyReasonCode,
  reason: string,
  facts: DecisionFacts,
): WriteSafetyPolicyDecision =>
  makeDecision({ effect: 'deny', reasonCode, reason }, facts);

export const allow = (
  reasonCode: WriteSafetyPolicyReasonCode,
  reason: string,
  facts: DecisionFacts,
): WriteSafetyPolicyDecision =>
  makeDecision({ effect: 'allow', reasonCode, reason }, facts);
