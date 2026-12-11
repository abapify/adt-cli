/**
 * Canonical fully qualified action matrix for the hyperfocused MCP surface.
 * The matrix is mechanically derived from the canonical scope catalogue to
 * avoid registration/policy cycles; tests prove exact equivalence with both
 * the canonical operation list and facade action constants.
 */

import { MCP_CANONICAL_FACADE_TOOL_NAMES } from '../tool-surface';
import { MCP_TOOL_SCOPE_CATALOGUE } from './scope-catalogue';

export type CanonicalFacadeOperation =
  (typeof MCP_CANONICAL_FACADE_TOOL_NAMES)[number];

function catalogueActions(
  operation: CanonicalFacadeOperation,
): readonly string[] {
  const scope = MCP_TOOL_SCOPE_CATALOGUE[operation];
  if (!scope || !('actionClasses' in scope)) {
    throw new Error(`Canonical facade ${operation} has no action catalogue`);
  }
  return Object.keys(scope.actionClasses);
}

/**
 * Canonical matrix derived mechanically from the scope catalogue. Tests prove
 * exact equivalence with the exported facade action constants, while deriving
 * here avoids a registration/policy circular dependency.
 */
export const HYPERFOCUSED_ACTION_MATRIX = {
  sap_admin: catalogueActions('sap_admin'),
  sap_read: catalogueActions('sap_read'),
  sap_search: catalogueActions('sap_search'),
  sap_navigate: catalogueActions('sap_navigate'),
  sap_quality: catalogueActions('sap_quality'),
  sap_activate: catalogueActions('sap_activate'),
  sap_write: catalogueActions('sap_write'),
  sap_transport: catalogueActions('sap_transport'),
} as const satisfies Record<CanonicalFacadeOperation, readonly string[]>;

const HYPERFOCUSED_MATRIX_ENTRIES = [
  ['sap_admin', HYPERFOCUSED_ACTION_MATRIX.sap_admin],
  ['sap_read', HYPERFOCUSED_ACTION_MATRIX.sap_read],
  ['sap_search', HYPERFOCUSED_ACTION_MATRIX.sap_search],
  ['sap_navigate', HYPERFOCUSED_ACTION_MATRIX.sap_navigate],
  ['sap_quality', HYPERFOCUSED_ACTION_MATRIX.sap_quality],
  ['sap_activate', HYPERFOCUSED_ACTION_MATRIX.sap_activate],
  ['sap_write', HYPERFOCUSED_ACTION_MATRIX.sap_write],
  ['sap_transport', HYPERFOCUSED_ACTION_MATRIX.sap_transport],
] as const;

/** Fully qualified action identities in deterministic canonical facade order. */
export const HYPERFOCUSED_ACTIONS: readonly string[] =
  HYPERFOCUSED_MATRIX_ENTRIES.flatMap(([operation, actions]) =>
    actions.map((action) => `${operation}.${action}`),
  );

export interface HyperfocusedActionIdentity {
  readonly operation: CanonicalFacadeOperation;
  readonly action: string;
  readonly qualifiedAction: string;
}

/**
 * Parse exactly one fully qualified canonical facade action. Splitting on the
 * first dot avoids ambiguity because canonical operation and action names do
 * not contain dots.
 */
export function parseHyperfocusedAction(
  value: unknown,
): HyperfocusedActionIdentity | undefined {
  if (typeof value !== 'string') return undefined;
  const separator = value.indexOf('.');
  if (separator <= 0 || separator === value.length - 1) return undefined;
  const operation = value.slice(0, separator);
  const action = value.slice(separator + 1);
  const canonicalOperation = MCP_CANONICAL_FACADE_TOOL_NAMES.find(
    (name) => name === operation,
  );
  if (!canonicalOperation) return undefined;
  const actions = HYPERFOCUSED_ACTION_MATRIX[canonicalOperation];
  if (!(actions as readonly string[]).includes(action)) return undefined;
  return {
    operation: canonicalOperation,
    action,
    qualifiedAction: value,
  };
}

/** Canonicalize universal tool input to its underlying facade invocation. */
export function canonicalizeHyperfocusedInvocation(
  operation: string,
  args: Readonly<Record<string, unknown>>,
): { operation: string; args: Readonly<Record<string, unknown>> } {
  if (operation !== 'sap') return { operation, args };
  const identity = parseHyperfocusedAction(args.action);
  if (!identity) return { operation, args };
  return {
    operation: identity.operation,
    args: { ...args, action: identity.action },
  };
}
