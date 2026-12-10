import { WriteSafetyPolicyError } from './policy-types';

export type WriteSafetyDenyActionMatcher =
  | { readonly kind: 'operation'; readonly operation: string }
  | {
      readonly kind: 'exact-action';
      readonly operation: string;
      readonly action: string;
    }
  | {
      readonly kind: 'action-prefix';
      readonly operation: string;
      readonly actionPrefix: string;
    };

export interface WriteSafetyDenyActionInvocation {
  readonly operation: string;
  readonly action?: string;
}

interface DenyActionRuleParts {
  readonly raw: string;
  readonly trimmed: string;
  readonly separatorCount: number;
  readonly wildcardCount: number;
  readonly hasInvalidEscape: boolean;
  readonly operation: string;
  readonly actionSegment?: string;
}

type DenyActionTrimmedRule = Pick<DenyActionRuleParts, 'trimmed'>;

interface CharacterCountInput {
  readonly value: string;
  readonly character: string;
}

interface DenyActionSeparatorScan {
  readonly separatorIndexes: readonly number[];
  readonly hasInvalidEscape: boolean;
}

interface DenyActionRuleSplitInput {
  readonly trimmed: string;
  readonly separatorIndexes: readonly number[];
}

function failPolicy(message: string): never {
  throw new WriteSafetyPolicyError(message);
}

function countCharacter(input: CharacterCountInput): number {
  return input.value.split(input.character).length - 1;
}

/**
 * `.` separates operation and action. `\.` is the one supported escape and
 * represents a literal dot inside either segment, which keeps dotted SDK
 * operation identities representable without regular expressions.
 */
function scanDenyActionSeparators(
  rule: DenyActionTrimmedRule,
): DenyActionSeparatorScan {
  const separatorIndexes: number[] = [];
  let hasInvalidEscape = false;
  const trimmed = rule.trimmed;
  for (let index = 0; index < trimmed.length; index += 1) {
    const character = trimmed[index];
    if (character === '\\') {
      if (trimmed[index + 1] === '.') {
        index += 1;
      } else {
        hasInvalidEscape = true;
      }
      continue;
    }
    if (character === '.') separatorIndexes.push(index);
  }
  return { separatorIndexes, hasInvalidEscape };
}

function splitDenyActionRule(
  input: DenyActionRuleSplitInput,
): Pick<DenyActionRuleParts, 'operation' | 'actionSegment'> {
  const trimmed = input.trimmed;
  const separator = input.separatorIndexes[0];
  const operationSource =
    separator === undefined ? trimmed : trimmed.slice(0, separator);
  return {
    operation: operationSource.trim().replaceAll('\\.', '.'),
    ...(separator === undefined
      ? {}
      : {
          actionSegment: trimmed
            .slice(separator + 1)
            .trim()
            .replaceAll('\\.', '.'),
        }),
  };
}

function denyActionRuleParts(rule: string): DenyActionRuleParts {
  const trimmed = rule.trim();
  const separatorScan = scanDenyActionSeparators({ trimmed });
  return {
    raw: rule,
    trimmed,
    separatorCount: separatorScan.separatorIndexes.length,
    wildcardCount: countCharacter({ value: trimmed, character: '*' }),
    hasInvalidEscape: separatorScan.hasInvalidEscape,
    ...splitDenyActionRule({
      trimmed,
      separatorIndexes: separatorScan.separatorIndexes,
    }),
  };
}

type DenyActionRuleValidation = {
  readonly invalid: (parts: DenyActionRuleParts) => boolean;
  readonly message: (parts: DenyActionRuleParts) => string;
};

const DENY_ACTION_RULE_VALIDATIONS: readonly DenyActionRuleValidation[] = [
  {
    invalid: (parts) => parts.trimmed === '',
    message: () => 'Write-safety denyActions entries must not be empty.',
  },
  {
    invalid: (parts) => parts.hasInvalidEscape,
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". Backslashes are supported only in the "\\." escape sequence for literal dots.`,
  },
  {
    invalid: (parts) => parts.separatorCount > 1,
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". Use <operation> or one <operation>.<action> separator; escape literal dots as "\\.".`,
  },
  {
    invalid: (parts) => parts.operation === '',
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". Operation segment must not be empty.`,
  },
  {
    invalid: (parts) => parts.actionSegment === '',
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". Action segment must not be empty.`,
  },
  {
    invalid: (parts) => parts.wildcardCount > 1,
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". At most one wildcard is allowed.`,
  },
  {
    invalid: (parts) => parts.operation.includes('*'),
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". Wildcards are not allowed in the operation segment.`,
  },
  {
    invalid: (parts) =>
      parts.wildcardCount === 1 &&
      (parts.actionSegment === undefined || !parts.actionSegment.endsWith('*')),
    message: (parts) =>
      `Unsupported write-safety denyActions rule "${parts.raw}". A wildcard is allowed only as the final action character.`,
  },
];

function validateDenyActionRule(parts: DenyActionRuleParts): void {
  const failure = DENY_ACTION_RULE_VALIDATIONS.find((validation) =>
    validation.invalid(parts),
  );
  if (failure) {
    failPolicy(failure.message(parts));
  }
}

function validatedFinalActionPrefix(parts: DenyActionRuleParts): string {
  const actionSegment = parts.actionSegment;
  if (actionSegment?.endsWith('*') !== true) {
    throw new Error('Internal deny-action validation inconsistency.');
  }
  return actionSegment.slice(0, -1);
}

function matcherForDenyActionRule(
  parts: DenyActionRuleParts,
): WriteSafetyDenyActionMatcher {
  if (parts.wildcardCount === 1) {
    return {
      kind: 'action-prefix',
      operation: parts.operation,
      actionPrefix: validatedFinalActionPrefix(parts),
    };
  }
  if (parts.actionSegment !== undefined) {
    return {
      kind: 'exact-action',
      operation: parts.operation,
      action: parts.actionSegment,
    };
  }
  return { kind: 'operation', operation: parts.operation };
}

/**
 * Parse one deterministic deny-action rule. The operation segment may contain
 * spaces because CLI operations are command paths; only surrounding whitespace
 * is trimmed. Matching itself is case-sensitive and never uses regular
 * expressions.
 */
export function parseWriteSafetyDenyAction(
  rule: string,
): WriteSafetyDenyActionMatcher {
  const parts = denyActionRuleParts(rule);
  validateDenyActionRule(parts);
  return matcherForDenyActionRule(parts);
}

/** Case-sensitive exact matcher for one parsed deny-action rule. */
export function matchesWriteSafetyDenyAction(
  matcher: WriteSafetyDenyActionMatcher,
  invocation: WriteSafetyDenyActionInvocation,
): boolean {
  if (matcher.operation !== invocation.operation) return false;
  if (matcher.kind === 'operation') return true;
  if (invocation.action === undefined) return false;
  if (matcher.kind === 'exact-action') {
    return invocation.action === matcher.action;
  }
  return invocation.action.startsWith(matcher.actionPrefix);
}
