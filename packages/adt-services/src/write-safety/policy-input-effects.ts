import type { WriteSafetyInventoryEntry, WriteSafetyRiskClass } from './types';

type WriteSafetyInputRule =
  | {
      readonly kind: 'add-risk';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
      readonly riskClass: WriteSafetyRiskClass;
    }
  | {
      readonly kind: 'replace-risk';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
      readonly riskClass: WriteSafetyRiskClass;
      readonly replacementRiskClass: WriteSafetyRiskClass;
    }
  | {
      readonly kind: 'suppress-mutation';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
    }
  | {
      readonly kind: 'omit-transport-context';
      readonly entryId: string;
      readonly flag: string;
      readonly expected: boolean;
    };

type RiskOnlyRule = Extract<
  WriteSafetyInputRule,
  { readonly kind: 'add-risk' | 'replace-risk' }
>;
type AddRiskRule = Extract<WriteSafetyInputRule, { readonly kind: 'add-risk' }>;
type ReplaceRiskRule = Extract<
  WriteSafetyInputRule,
  { readonly kind: 'replace-risk' }
>;

export interface InputEffects {
  readonly riskClasses: readonly WriteSafetyRiskClass[];
  readonly mutationSuppressed: boolean;
  /** False when the operation can mutate child tasks unknown before dispatch. */
  readonly transportContextExact: boolean;
}

/**
 * Executable input effects for inventory-documented flags. This table is
 * deliberately small and keyed by stable inventory entry IDs; prose in
 * `inputDependent` remains evidence and is never parsed as policy.
 */
const INPUT_EFFECT_RULES: readonly WriteSafetyInputRule[] = [
  {
    kind: 'add-risk',
    entryId: 'sap.repository.object.write',
    flag: 'activate',
    expected: true,
    riskClass: 'activation',
  },
  {
    kind: 'replace-risk',
    entryId: 'sap.repository.checkin',
    flag: 'activate',
    expected: false,
    riskClass: 'activation',
    replacementRiskClass: 'write',
  },
  {
    kind: 'suppress-mutation',
    entryId: 'sap.repository.checkin',
    flag: 'dryRun',
    expected: true,
  },
  {
    kind: 'add-risk',
    entryId: 'sap.execution.abap_run',
    flag: 'keepClass',
    expected: false,
    riskClass: 'destructive_delete',
  },
  {
    kind: 'omit-transport-context',
    entryId: 'sap.transport.request.release',
    flag: 'releaseAll',
    expected: true,
  },
  {
    kind: 'omit-transport-context',
    entryId: 'sap.transport.request.reassign',
    flag: 'recursive',
    expected: true,
  },
];

const uniqueRiskClasses = (
  riskClasses: readonly WriteSafetyRiskClass[],
): readonly WriteSafetyRiskClass[] => [...new Set(riskClasses)];

const ruleApplies = (
  rule: WriteSafetyInputRule,
  entry: WriteSafetyInventoryEntry,
  input: Readonly<Record<string, unknown>> | undefined,
): boolean =>
  rule.entryId === entry.id &&
  Boolean(entry.inputDependent) &&
  input?.[rule.flag] === rule.expected;

const replaceRiskClass = (
  riskClass: WriteSafetyRiskClass,
  rule: ReplaceRiskRule,
): WriteSafetyRiskClass =>
  riskClass === rule.riskClass ? rule.replacementRiskClass : riskClass;

const withAddedRisk = (
  effects: InputEffects,
  entry: WriteSafetyInventoryEntry,
  rule: AddRiskRule,
): InputEffects => {
  if (!entry.conditionalRiskClasses?.includes(rule.riskClass)) return effects;
  return {
    ...effects,
    riskClasses: uniqueRiskClasses([...effects.riskClasses, rule.riskClass]),
  };
};

const withReplacedRisk = (
  effects: InputEffects,
  rule: ReplaceRiskRule,
): InputEffects => ({
  ...effects,
  riskClasses: uniqueRiskClasses(
    effects.riskClasses.map((riskClass) => replaceRiskClass(riskClass, rule)),
  ),
});

const withSuppressedMutation = (): InputEffects => ({
  riskClasses: ['read'],
  mutationSuppressed: true,
  transportContextExact: true,
});

const withInexactTransportContext = (effects: InputEffects): InputEffects => ({
  ...effects,
  transportContextExact: false,
});

function applyRiskRule(
  effects: InputEffects,
  entry: WriteSafetyInventoryEntry,
  rule: RiskOnlyRule,
): InputEffects {
  return rule.kind === 'add-risk'
    ? withAddedRisk(effects, entry, rule)
    : withReplacedRisk(effects, rule);
}

function applyInputEffectRule(
  effects: InputEffects,
  entry: WriteSafetyInventoryEntry,
  rule: WriteSafetyInputRule,
): InputEffects {
  if (rule.kind === 'suppress-mutation') return withSuppressedMutation();
  if (rule.kind === 'omit-transport-context') {
    return withInexactTransportContext(effects);
  }
  return applyRiskRule(effects, entry, rule);
}

/** Derive effective risk and mutation suppression from documented input flags. */
export function deriveInputEffects(
  entry: WriteSafetyInventoryEntry,
  input: Readonly<Record<string, unknown>> | undefined,
  baseRiskClasses: readonly WriteSafetyRiskClass[] = [entry.riskClass],
  options: { honorMutationSuppression?: boolean } = {},
): InputEffects {
  if (
    options.honorMutationSuppression !== false &&
    INPUT_EFFECT_RULES.some(
      (rule) =>
        rule.kind === 'suppress-mutation' && ruleApplies(rule, entry, input),
    )
  ) {
    return withSuppressedMutation();
  }

  const initial: InputEffects = {
    riskClasses: uniqueRiskClasses(baseRiskClasses),
    mutationSuppressed: false,
    transportContextExact: true,
  };
  return INPUT_EFFECT_RULES.reduce<InputEffects>(
    (effects, rule) =>
      rule.kind !== 'suppress-mutation' && ruleApplies(rule, entry, input)
        ? applyInputEffectRule(effects, entry, rule)
        : effects,
    initial,
  );
}
