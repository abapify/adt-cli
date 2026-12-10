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
