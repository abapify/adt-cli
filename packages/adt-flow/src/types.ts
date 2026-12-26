import type {
  TransportSourceManifest,
  TransportSourceManifestObject,
} from '@abapify/adk';
import type {
  SourceVersionRef,
  UsageReferencesResult,
} from '@abapify/adt-client';
import type { FlowConfig } from '@abapify/adt-config';
import type { FormatPlugin } from '@abapify/adt-plugin';

export type FlowCheckoutMode = 'base' | 'head';

export type FlowErrorCode =
  | 'configuration_invalid'
  | 'format_unsupported'
  | 'invalid_input'
  | 'internal_error'
  | 'manifest_inexact'
  | 'object_metadata_unavailable'
  | 'path_invalid'
  | 'path_collision'
  | 'working_tree_diverged'
  | 'sap_operation_failed'
  | 'apply_failed'
  | 'workspace_root_changed';

export class AdtFlowError extends Error {
  override readonly name = 'AdtFlowError';

  constructor(
    readonly code: FlowErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}

/**
 * Structured detail for the transport-manifest diagnostic raised when two
 * explicit ADT subtypes claim the same canonical repository object. The
 * subtype pair is lexicographically sorted so it is independent of manifest
 * row order.
 */
export interface FlowManifestSubtypeConflictDetails {
  readonly diagnostic: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT';
  /** Canonical main-type object identity, for example `R3TR/PROG/ZREPORT`. */
  readonly object: string;
  /** The two conflicting explicit ADT subtypes in deterministic order. */
  readonly subtypes: readonly [string, string];
}

/** Narrow public error contract for contradictory explicit subtype evidence. */
export type FlowManifestSubtypeConflictError = AdtFlowError & {
  readonly code: 'invalid_input';
  readonly details: FlowManifestSubtypeConflictDetails;
};

/** Identify the public subtype-conflict diagnostic without trusting `message`. */
export function isFlowManifestSubtypeConflictError(
  error: unknown,
): error is FlowManifestSubtypeConflictError {
  if (
    !(error instanceof AdtFlowError) ||
    error.code !== 'invalid_input' ||
    !error.details
  ) {
    return false;
  }
  const details = error.details;
  const subtypes = details['subtypes'];
  return (
    details['diagnostic'] === 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT' &&
    typeof details['object'] === 'string' &&
    details['object'].length > 0 &&
    Array.isArray(subtypes) &&
    subtypes.length === 2 &&
    typeof subtypes[0] === 'string' &&
    typeof subtypes[1] === 'string' &&
    subtypes[0] < subtypes[1]
  );
}

export interface FlowObjectIdentity extends TransportSourceManifestObject {
  canonical: string;
  /**
   * Full ADT type when the normalized input carries a subtype
   * (e.g. `'PROG/I'` for an ABAP include). Omitted for plain main types
   * (e.g. `'PROG'`) so persisted descriptors and abapGit ownership, which
   * key on the normalized main type, stay backward-compatible.
   */
  adtType?: string;
}

export interface FlowObjectModel {
  object: unknown;
  packagePath: string[];
  applicationComponent?: string;
  /** Total SAP metadata calls made while loading this object (including package hierarchy). */
  metadataCalls?: number;
}

/**
 * A touched object reference handed to the optional where-used impact ports.
 * `uri` carries the transport inventory URI when the manifest recorded one.
 */
export interface NoteImpactObjectRef {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
}

/**
 * Identifies which object and component an immutable source read belongs
 * to, so a failed read can carry safe structured diagnostics.
 */
export interface SourceReadContext {
  object?: string;
  component?: string;
}

export interface FlowCheckoutDependencies {
  format: FormatPlugin;
  buildManifest(
    transports: string[],
    options: { objectTypes?: string[]; concurrency: number },
  ): Promise<TransportSourceManifest>;
  readSource(
    version: SourceVersionRef,
    maxBytes: number,
    context?: SourceReadContext,
  ): Promise<string>;
  loadObject(object: FlowObjectIdentity): Promise<FlowObjectModel>;
  /** Resolve the ADT URI for a touched object; undefined means unresolved. */
  resolveNoteObjectUri?: (
    object: NoteImpactObjectRef,
  ) => Promise<string | undefined>;
  /** Run the ADT usageReferences (where-used) search for one resolved URI. */
  findUsageReferences?: (options: {
    uri: string;
    maxResults?: number;
  }) => Promise<UsageReferencesResult>;
}

export interface FlowCheckoutInput {
  root: string;
  transports: string[];
  mode?: FlowCheckoutMode;
  /**
   * Materialize only manifest entries with exact source boundaries. This is an
   * explicit caller opt-in; ordinary checkout remains fail-closed.
   */
  partial?: boolean;
  /**
   * Persist only source-free transport inventory when manifest exactness is
   * unavailable. Other checkout failures remain fail-closed.
   */
  indexOnInexact?: boolean;
  /** Recompute the inventory so a report cannot reuse a legacy incomplete index. */
  verifyInventory?: boolean;
  /**
   * Package prefixes (e.g. `['Z', 'Y']`) that opt the run into enriching
   * `.adt/notes/<note>.json` descriptors with where-used impact analysis.
   * Omitted or empty keeps the metadata-only behavior with zero extra
   * SAP network calls.
   */
  noteImpactPackages?: readonly string[];
  config: FlowConfig;
}

/** Persist transport inventory and unresolved-boundary descriptors only. */
export interface FlowIndexInput {
  root: string;
  transports: string[];
  /** Preserve an explicit base boundary when indexing a checkout fallback. */
  mode?: FlowCheckoutMode;
  /** See {@link FlowCheckoutInput.noteImpactPackages}. */
  noteImpactPackages?: readonly string[];
  config: FlowConfig;
}

export interface FlowSkippedObject {
  object: string;
  component: string;
  diagnostic: string;
  sourceTransport?: string;
  /** Pipeline stage whose failure produced this omission (when applicable). */
  stage?: 'source';
}

export interface FlowCheckoutResult {
  inventory?: TransportSourceManifest['inventory'];
  inventoryResolutions?: TransportSourceManifest['inventoryResolutions'];
  /** Exact added-object identities left absent from the resulting base workspace. */
  absentObjects?: string[];
  indexedOnly?: boolean;
  mode: FlowCheckoutMode;
  requestedTransports: string[];
  scopeTransports: string[];
  changed: string[];
  moved: Array<{ from: string; to: string }>;
  removed: string[];
  unchanged: string[];
  descriptors: string[];
  skipped: FlowSkippedObject[];
  /**
   * Components materialized from immutable versions derived from sibling
   * in-scope provenance instead of their own scope-attributed versions.
   * Present so derived coverage cannot be mistaken for scope provenance.
   */
  derived?: FlowSkippedObject[];
  /**
   * Objects materialized successfully from explicit inexact evidence, such as
   * active metadata-only dictionary snapshots. Caveats are not omissions, but
   * they are never exact transport-boundary provenance.
   */
  caveats?: FlowSkippedObject[];
  sapCalls: { manifest: number; metadata: number; source: number };
  fastPath: 'exact-head' | 'indexed-components' | 'none';
}
