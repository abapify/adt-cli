/**
 * Write-safety mutation inventory contract.
 *
 * This module is evidence input for a future central policy evaluator. It
 * deliberately contains no enforcement logic and no dependency on CLI/MCP
 * transports.
 */

export const WRITE_SAFETY_INVENTORY_SCHEMA_VERSION =
  'write-safety-inventory/v1';

export const WRITE_SAFETY_RISK_CLASSES = [
  'read',
  'write',
  'activation',
  'transport_mutation',
  'destructive_delete',
  'external_side_effects',
] as const;

export type WriteSafetyRiskClass = (typeof WRITE_SAFETY_RISK_CLASSES)[number];

export const WRITE_SAFETY_MUTATION_KINDS = [
  'none',
  'create',
  'update',
  'upsert',
  'delete',
  'activate',
  'lock',
  'unlock',
  'transport_create',
  'transport_update',
  'transport_release',
  'transport_delete',
  'transport_reassign',
  'transport_task_create',
  'publish',
  'unpublish',
  'execute',
  'external_call',
  'configure',
  'local_write',
  'local_state',
  'network_server',
  'dynamic_request',
  'repository_sync',
  'branch_mutation',
] as const;

export type WriteSafetyMutationKind =
  (typeof WRITE_SAFETY_MUTATION_KINDS)[number];

export const WRITE_SAFETY_SURFACES = ['cli', 'mcp', 'sdk', 'rest'] as const;

export type WriteSafetySurface = (typeof WRITE_SAFETY_SURFACES)[number];

export interface WriteSafetySurfaceBinding {
  readonly surface: WriteSafetySurface;
  /**
   * Exact surface operation: CLI command path (`source put`), MCP tool name
   * (`update_source`), or public SDK member (`CheckinService.checkin`).
   */
  readonly operation: string;
  /** Dynamic action within one surface operation, when the surface has one. */
  readonly action?: string;
  /**
   * How the surface is made available. Undefined means built-in/static for
   * CLI/MCP; `dynamic-plugin` marks first-party but config-loaded CLI commands.
   */
  readonly availability?: 'builtin' | 'dynamic-plugin' | 'programmatic';
  /**
   * Additional mutation capabilities inherent to this surface implementation.
   * Use this when one binding performs operations beyond the canonical entry,
   * for example export/deploy pre-deploy package-reassignment deletion.
   */
  readonly additionalRiskClasses?: readonly WriteSafetyRiskClass[];
}

export type WriteSafetyObjectRelevance =
  'direct-input' | 'derived' | 'none' | 'unknown';

export type WriteSafetyPackageRelevance =
  | 'direct-input'
  | 'required-input'
  | 'optional-input'
  | 'derived'
  | 'none'
  | 'unknown';

export type WriteSafetyTransportRelevance =
  | 'direct-input'
  | 'required-input'
  | 'optional-input'
  | 'derived'
  | 'none'
  | 'unknown';

export const WRITE_SAFETY_SIDE_EFFECTS = [
  'sap_repository',
  'sap_activation',
  'sap_transport',
  'sap_lock',
  'sap_security_session',
  'sap_analysis_execution',
  'sap_external_execution',
  'external_git',
  'external_network',
  'local_filesystem',
  'local_workspace',
  'local_process',
  'local_session_state',
  'local_credentials',
  'unknown',
] as const;

export type WriteSafetySideEffect = (typeof WRITE_SAFETY_SIDE_EFFECTS)[number];

export type WriteSafetyConfidence = 'source-backed' | 'partially-inferred';

export interface WriteSafetyEvidence {
  readonly surface:
    'cli' | 'mcp' | 'adt-services' | 'adt-contracts' | 'adk' | 'plugin';
  /** Repository-relative source file. */
  readonly file: string;
  /** Exported or otherwise stable source symbol expected in that file. */
  readonly symbol: string;
  readonly note?: string;
}

export interface WriteSafetyInventoryEntry {
  /** Stable canonical identity, not tied to one transport surface. */
  readonly id: string;
  readonly title: string;
  readonly riskClass: WriteSafetyRiskClass;
  readonly mutationKind: WriteSafetyMutationKind;
  readonly surfaceBindings: readonly WriteSafetySurfaceBinding[];
  readonly objectRelevance: WriteSafetyObjectRelevance;
  readonly packageRelevance: WriteSafetyPackageRelevance;
  readonly transportRelevance: WriteSafetyTransportRelevance;
  /** SAP object types when source evidence makes them knowable. */
  readonly objectTypes?: readonly string[];
  readonly sideEffects: readonly WriteSafetySideEffect[];
  readonly evidence: readonly WriteSafetyEvidence[];
  readonly confidence: WriteSafetyConfidence;
  /** Additional risk classes possible only for specific invocation inputs. */
  readonly conditionalRiskClasses?: readonly WriteSafetyRiskClass[];
  /** Input-dependent behavior that a later evaluator must inspect. */
  readonly inputDependent?: string;
  readonly notes?: string;
}

export interface WriteSafetyInventoryDerivation {
  readonly method: 'checked-source-backed-manifest';
  readonly checkedSources: readonly string[];
  readonly boundary: readonly string[];
}

export interface WriteSafetyMutationInventory {
  readonly schemaVersion: typeof WRITE_SAFETY_INVENTORY_SCHEMA_VERSION;
  readonly riskClasses: readonly WriteSafetyRiskClass[];
  readonly mutationKinds: readonly WriteSafetyMutationKind[];
  readonly sideEffects: readonly WriteSafetySideEffect[];
  readonly derivation: WriteSafetyInventoryDerivation;
  readonly entries: readonly WriteSafetyInventoryEntry[];
}
