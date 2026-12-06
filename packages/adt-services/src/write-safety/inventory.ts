import {
  WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
  WRITE_SAFETY_MUTATION_KINDS,
  WRITE_SAFETY_RISK_CLASSES,
  WRITE_SAFETY_SIDE_EFFECTS,
  type WriteSafetyInventoryEntry,
  type WriteSafetyMutationInventory,
  type WriteSafetySurface,
} from './types';
import { WRITE_SAFETY_BASELINE_ENTRIES } from './inventory-baseline';
import { WRITE_SAFETY_REPOSITORY_ENTRIES } from './inventory-repository';
import { WRITE_SAFETY_TRANSPORT_ENTRIES } from './inventory-transport';
import { WRITE_SAFETY_GCTS_ENTRIES } from './inventory-gcts';
import { WRITE_SAFETY_LOCAL_ENTRIES } from './inventory-local';
import { WRITE_SAFETY_EXTERNAL_ENTRIES } from './inventory-external';

export const WRITE_SAFETY_MUTATION_ENTRIES: readonly WriteSafetyInventoryEntry[] =
  [
    ...WRITE_SAFETY_BASELINE_ENTRIES,
    ...WRITE_SAFETY_REPOSITORY_ENTRIES,
    ...WRITE_SAFETY_TRANSPORT_ENTRIES,
    ...WRITE_SAFETY_GCTS_ENTRIES,
    ...WRITE_SAFETY_LOCAL_ENTRIES,
    ...WRITE_SAFETY_EXTERNAL_ENTRIES,
  ];

export const WRITE_SAFETY_MUTATION_INVENTORY: WriteSafetyMutationInventory = {
  schemaVersion: WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
  riskClasses: WRITE_SAFETY_RISK_CLASSES,
  mutationKinds: WRITE_SAFETY_MUTATION_KINDS,
  sideEffects: WRITE_SAFETY_SIDE_EFFECTS,
  derivation: {
    method: 'checked-source-backed-manifest',
    checkedSources: [
      'packages/adt-mcp/src/lib/tools/index.ts actual registerTools wiring',
      'packages/adt-mcp/src/lib/tools/scope-catalogue.ts MCP operation classes',
      'packages/adt-cli/src/lib/cli.ts built-in Commander command tree',
      'entry evidence files and symbols',
    ],
    boundary: [
      'Built-in/static CLI commands are checked from the Commander tree; commands loaded only through user-configured dynamic plugins cannot be exhaustively known by this artifact.',
      'Registered MCP tools are checked through the MCP tool registry and scope catalogue; tools registered by a downstream embedding server outside registerTools are outside this inventory.',
      'Public service-level SDK operations are included where stable, but the ADK object model and low-level adt-client contract/fetch API are not exhaustively inventoried in this slice.',
      'Direct REST callers can use the authenticated generic fetch/proxy/repl escape hatches; those entries are input-dependent and intentionally not decomposed into every SAP endpoint.',
      'Read-only operations are sparse controls only, except where a mixed-action operation needs a read baseline.',
      'Optional output-file parameters on primarily read-only commands are not exhaustively modelled as local writes in this slice; primary-purpose file materialization commands are included.',
    ],
  },
  entries: WRITE_SAFETY_MUTATION_ENTRIES,
};

/** Return entries matching an exact surface operation, optionally narrowed by action. */
export function findWriteSafetyOperations(
  surface: WriteSafetySurface,
  operation: string,
  action?: string,
): readonly WriteSafetyInventoryEntry[] {
  const seen = new Set<string>();
  const matches: WriteSafetyInventoryEntry[] = [];
  for (const entry of WRITE_SAFETY_MUTATION_ENTRIES) {
    const matched = entry.surfaceBindings.some(
      (binding) =>
        binding.surface === surface &&
        binding.operation === operation &&
        (action === undefined ||
          binding.action === undefined ||
          binding.action === action),
    );
    if (matched && !seen.has(entry.id)) {
      seen.add(entry.id);
      matches.push(entry);
    }
  }
  return matches;
}

/** Exact binding lookup for policy code that knows surface, operation, and action. */
export function findWriteSafetyBinding(
  surface: WriteSafetySurface,
  operation: string,
  action?: string,
): WriteSafetyInventoryEntry | undefined {
  return WRITE_SAFETY_MUTATION_ENTRIES.find((entry) =>
    entry.surfaceBindings.some(
      (binding) =>
        binding.surface === surface &&
        binding.operation === operation &&
        binding.action === action,
    ),
  );
}
