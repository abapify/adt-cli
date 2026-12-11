/**
 * Non-authoritative tools/list projection for explicit write-safety
 * operation/action denies. Enforcement remains in the registered handler
 * wrapper; this module only makes discovery truthful for the static policy.
 */

import {
  matchesWriteSafetyDenyAction,
  parseWriteSafetyDenyAction,
  type WriteSafetyDenyActionMatcher,
} from '@abapify/adt-services';
import {
  inputSchemaWithActionEnum,
  readActionSchemaProjection,
} from './action-schema-projection';
import { parseHyperfocusedAction } from './hyperfocused-actions';

export interface WriteSafetyToolListEntryLike {
  readonly name: string;
  readonly inputSchema: Record<string, unknown>;
}

export function parseWriteSafetyDenyActionMatchers(
  denyActions: readonly string[],
): readonly WriteSafetyDenyActionMatcher[] {
  return denyActions.map((rule) => parseWriteSafetyDenyAction(rule));
}

function actionIsDenied(
  matchers: readonly WriteSafetyDenyActionMatcher[],
  operation: string,
  action: string,
): boolean {
  return matchers.some((matcher) =>
    matchesWriteSafetyDenyAction(matcher, { operation, action }),
  );
}

function stringRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Project the universal hyperfocused schema by translating every fully
 * qualified advertised action back to its canonical facade policy identity.
 * `sap` itself intentionally has no policy identity; malformed embedded
 * schemas remain discovery no-ops just like other dynamic-action tools.
 */
function projectHyperfocusedToolListEntry<
  Entry extends WriteSafetyToolListEntryLike,
>(
  entry: Entry,
  matchers: readonly WriteSafetyDenyActionMatcher[],
): Entry | undefined {
  const properties = stringRecord(entry.inputSchema.properties);
  const actionSchema = stringRecord(properties?.action);
  const actionEnum = actionSchema?.enum;
  if (
    !properties ||
    !actionSchema ||
    !Array.isArray(actionEnum) ||
    !actionEnum.every((action) => typeof action === 'string')
  ) {
    return entry;
  }

  const survivingActions = actionEnum.filter((qualifiedAction) => {
    const identity = parseHyperfocusedAction(qualifiedAction);
    if (!identity) return true;
    return !matchers.some((matcher) =>
      matchesWriteSafetyDenyAction(matcher, {
        operation: identity.operation,
        action: identity.action,
      }),
    );
  });
  if (survivingActions.length === actionEnum.length) return entry;
  if (survivingActions.length === 0) return undefined;
  return {
    ...entry,
    inputSchema: {
      ...entry.inputSchema,
      properties: {
        ...properties,
        action: { ...actionSchema, enum: survivingActions },
      },
    },
  };
}

/**
 * Project one serialized tool-list entry. The return value is undefined when
 * the whole tool must be omitted. Unknown operations, static tools hit only
 * by action-qualified rules, and malformed embedded schemas are discovery
 * no-ops; direct invocation remains enforcement-authoritative.
 */
export function projectWriteSafetyDeniedToolListEntry<
  Entry extends WriteSafetyToolListEntryLike,
>(
  entry: Entry,
  matchers: readonly WriteSafetyDenyActionMatcher[],
): Entry | undefined {
  if (matchers.length === 0) return entry;
  if (entry.name === 'sap') {
    return projectHyperfocusedToolListEntry(entry, matchers);
  }

  if (
    matchers.some(
      (matcher) =>
        matcher.kind === 'operation' && matcher.operation === entry.name,
    )
  ) {
    return undefined;
  }

  const projection = readActionSchemaProjection(entry.name, entry.inputSchema);
  if (!projection) return entry;

  const deniedActions = projection.actionEnum.filter((action) =>
    actionIsDenied(matchers, entry.name, action),
  );
  if (deniedActions.length === 0) return entry;
  if (deniedActions.length === projection.actionEnum.length) return undefined;

  const denied = new Set(deniedActions);
  return {
    ...entry,
    inputSchema: inputSchemaWithActionEnum(
      entry.inputSchema,
      projection,
      projection.actionEnum.filter((action) => !denied.has(action)),
    ),
  };
}

/** Deterministically project an ordered discovery list with pre-parsed rules. */
export function projectWriteSafetyDeniedToolListEntriesWithMatchers<
  Entry extends WriteSafetyToolListEntryLike,
>(
  entries: readonly Entry[],
  matchers: readonly WriteSafetyDenyActionMatcher[],
): Entry[] {
  return entries.flatMap((entry) => {
    const projected = projectWriteSafetyDeniedToolListEntry(entry, matchers);
    return projected ? [projected] : [];
  });
}

/** Parse the static rule list once, then project an ordered discovery list. */
export function projectWriteSafetyDeniedToolListEntries<
  Entry extends WriteSafetyToolListEntryLike,
>(entries: readonly Entry[], denyActions: readonly string[]): Entry[] {
  return projectWriteSafetyDeniedToolListEntriesWithMatchers(
    entries,
    parseWriteSafetyDenyActionMatchers(denyActions),
  );
}
