import {
  reconcileCtsDeletions,
  type FlowDeletionInput,
  type FlowDeletionResult,
} from './cts-deletions';
import { mkdir, open, realpath, stat, unlink } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import {
  isRepositoryObjectSubtypeConflictDiagnostic,
  METADATA_SNAPSHOT_OBJECT_TYPES,
} from '@abapify/adk';
import type {
  TransportSourceManifest,
  TransportSourceManifestAbsentComponent,
  TransportSourceManifestEntry,
  TransportSourceManifestObject,
} from '@abapify/adk';
import type { SourceVersionRef } from '@abapify/adt-client';
import {
  FormatMaterializationError,
  type FormatMaterializationResult,
  type FormatPlugin,
  type MaterializedFormatFile,
} from '@abapify/adt-plugin';
import { compareStrings, digest, sha256, stableJson } from './deterministic';
import { preserveUnselectedClassComponents } from './class-component-preservation';
import {
  isProgTextPoolFilename,
  progTextPoolSourceKey,
} from './prog-text-pool';
import {
  createTombstoneDescriptor,
  objectDescriptorPath,
  objectIdentity,
  transportDescriptorPath,
} from './identity';
import { repositoryType } from './adt-client-adapter';
import {
  DMEE_LOAD_OMISSION_DIAGNOSTICS,
  dmeeLoadDiagnostic,
  isDmeeObjectType,
} from './dmee-diagnostic';
import {
  applyRepositoryPlan,
  findDivergedOwnedPath,
  planRepositoryChanges,
  readRegularText,
  readText,
  verifyOwnedHashes,
  walkFiles,
  type DesiredFile,
  type RepositoryPlan,
} from './repository';
import { addNoteDescriptors, hasNoteInventory } from './note-descriptors';
import { normalizeNoteImpactPackages } from './note-impact';
import {
  flowConfigSchema,
  objectDescriptorSchema,
  transportDescriptorSchema,
  type ComponentDeletion,
  type ObjectDescriptor,
  type OwnedFile,
  type TransportDescriptor,
} from './schemas';
import { FlowConfig } from '@abapify/adt-config';
import {
  AdtFlowError,
  type FlowCheckoutDependencies,
  type FlowCheckoutInput,
  type FlowCheckoutResult,
  type FlowIndexInput,
  type FlowObjectIdentity,
  type FlowObjectModel,
  type FlowSkippedObject,
} from './types';

const TRANSPORT = /^[A-Z0-9]{10}$/;
const DEFAULT_METADATA_CONCURRENCY = 4;
const DEFAULT_SOURCE_CONCURRENCY = 4;
const DEFAULT_MAX_SOURCE_BYTES = 4 * 1024 * 1024;

type BuildManifestOptions = Parameters<
  FlowCheckoutDependencies['buildManifest']
>[1];

class Limiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly maximum: number) {}

  async run<T>(operation: () => Promise<T>): Promise<T> {
    while (this.active >= this.maximum) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active += 1;
    try {
      return await operation();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

function normalizeTransports(values: readonly string[]): string[] {
  const normalized = [
    ...new Set(values.map((value) => value.trim().toUpperCase())),
  ]
    .filter(Boolean)
    .sort((a, b) => compareStrings(a, b));
  if (
    normalized.length === 0 ||
    normalized.some((value) => !TRANSPORT.test(value))
  ) {
    throw new AdtFlowError(
      'configuration_invalid',
      'At least one ten-character transport number is required.',
    );
  }
  return normalized;
}

async function readDescriptor<T>(
  root: string,
  path: string,
  parser: { safeParse(value: unknown): { success: boolean; data?: T } },
): Promise<T | undefined> {
  const content = await readText(root, path);
  if (content === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new AdtFlowError(
      'configuration_invalid',
      'A flow descriptor is not valid JSON.',
      { path },
    );
  }
  const result = parser.safeParse(value);
  if (!result.success || result.data === undefined) {
    throw new AdtFlowError(
      'configuration_invalid',
      'A flow descriptor uses an unsupported or invalid schema.',
      { path },
    );
  }
  return result.data;
}

function packageMatches(
  packageName: string | undefined,
  configured: readonly string[] | undefined,
): boolean {
  if (!configured || configured.length === 0) return true;
  if (!packageName) return false;
  const candidate = packageName.toUpperCase();
  return configured.some((item) => {
    const root = item.trim().toUpperCase();
    return candidate === root || candidate.startsWith(`${root}_`);
  });
}

function applicationComponentMatches(
  component: string | undefined,
  configured: readonly string[] | undefined,
): boolean {
  if (!configured || configured.length === 0) return true;
  if (!component) return false;
  return configured.some(
    (item) => item.trim().toUpperCase() === component.toUpperCase(),
  );
}

function isApplicationComponentExcluded(
  config: FlowConfig,
  model: FlowObjectModel,
): boolean {
  return !applicationComponentMatches(
    model.applicationComponent,
    config.include?.applicationComponents,
  );
}

function isUnsupportedEntry(entry: TransportSourceManifestEntry): boolean {
  return (
    entry.changeKind === 'unsupported' ||
    entry.diagnostic?.code === 'OBJECT_TYPE_UNSUPPORTED'
  );
}

/**
 * A component whose boundaries were derived from sibling in-scope provenance
 * instead of its own scope-attributed versions. It materializes from real
 * immutable versions but is never presented as scope-attributed provenance.
 */
function isDerivedEntry(entry: TransportSourceManifestEntry): boolean {
  return entry.diagnostic?.code === 'SOURCE_COMPONENT_SCOPE_DERIVED';
}
function isProgramTextPoolEntry(entry: TransportSourceManifestEntry): boolean {
  return materializedObject(entry).type.trim().toUpperCase() === 'PROG/PX';
}

function isClassTextPoolEntry(entry: TransportSourceManifestEntry): boolean {
  return materializedObject(entry).type.trim().toUpperCase() === 'CLAS/PX';
}

function isTextPoolEntry(entry: TransportSourceManifestEntry): boolean {
  return isProgramTextPoolEntry(entry) || isClassTextPoolEntry(entry);
}

/**
 * Whether the selected format writes classic abapGit output: the legacy
 * `abapgit` format id without the AFF output option. Legacy output stores
 * `<PROGDIR>`/`<TPOOL>` inside one `<name>.prog.xml` owned by
 * `R3TR/PROG/<NAME>` and class text symbols as `<TPOOL>` inside
 * `<name>.clas.xml` owned by `R3TR/CLAS/<NAME>`, while AFF output keeps the
 * dedicated `PROG/PX` identity with its
 * `.prog.{texts,selections,headings}.<lang>.properties` file family.
 */
function isLegacyAbapGitFormat(config: FlowConfig): boolean {
  return (
    config.format.id === 'abapgit' &&
    config.format.options?.['format'] !== 'aff'
  );
}

/** Owner type a text-pool identity folds to in the legacy abapGit format. */
function legacyFoldedOwnerType(type: string): string {
  if (type === 'PROG/PX') return 'PROG';
  if (type === 'CLAS/PX') return 'CLAS';
  return type;
}

/**
 * Identity used for grouping and reporting. In legacy abapgit mode a
 * `LIMU/REPT` text-pool leaf (materialized `PROG/PX` or `CLAS/PX`) folds
 * into its owning identity (`R3TR/PROG/<NAME>` or `R3TR/CLAS/<NAME>` without
 * an ADT subtype) so program/class source and text-pool parts group into
 * one object, load one `AdkProgram`/`AdkClass`, and serialize into one
 * `.prog.xml`/`.clas.xml`. The raw manifest entry keeps its `PROG/PX`/
 * `CLAS/PX` type for the exactness and derived-boundary guards.
 */
function foldLegacyAbapGitIdentity(
  object: TransportSourceManifestObject,
  config: FlowConfig,
): FlowObjectIdentity {
  const identity = objectIdentity(object);
  if (!isLegacyAbapGitFormat(config)) {
    return identity;
  }
  const foldedType = legacyFoldedOwnerType(identity.type);
  if (foldedType === identity.type) {
    return identity;
  }
  const folded: FlowObjectIdentity = {
    ...identity,
    type: foldedType,
    canonical: `${identity.pgmid}/${foldedType}/${identity.name}`,
  };
  delete folded.adtType;
  return folded;
}

/**
 * A deterministic format limitation is reportable: the legacy format cannot
 * serialize a component it does not map, and a partial checkout records the
 * omission instead of failing. The check stays at materialization time so
 * every format plugin keeps its own fail-closed contract.
 */
function toFormatUnsupportedSkipped(
  entry: TransportSourceManifestEntry,
  diagnostic:
    | 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED'
    | 'FORMAT_MATERIALIZATION_UNSUPPORTED',
): FlowSkippedObject {
  return {
    object: `${entry.object.type}/${entry.object.name}`,
    component: entry.component.id,
    diagnostic,
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
  };
}

/** The readSource diagnostics a partial checkout may degrade on. */
const SOURCE_READ_OMISSION_DIAGNOSTICS = new Set([
  'SOURCE_VERSION_READ_FAILED',
  'SOURCE_VERSION_TOO_LARGE',
]);

/** The format-plugin error codes a partial checkout may degrade on. */
function formatOmissionDiagnostic(
  diagnostic: string,
):
  | 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED'
  | 'FORMAT_MATERIALIZATION_UNSUPPORTED'
  | undefined {
  return diagnostic === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED' ||
    diagnostic === 'FORMAT_MATERIALIZATION_UNSUPPORTED'
    ? diagnostic
    : undefined;
}

/** Whether the error is the enriched immutable-source retrieval failure. */
function isSourceRetrievalFailure(error: unknown): error is AdtFlowError {
  return (
    error instanceof AdtFlowError &&
    error.code === 'sap_operation_failed' &&
    SOURCE_READ_OMISSION_DIAGNOSTICS.has(
      String(error.details?.['diagnostic'] ?? ''),
    )
  );
}

/** The omission diagnostic recorded for a failed immutable source read. */
function sourceOmissionDiagnostic(error: AdtFlowError): string {
  return error.details?.['diagnostic'] === 'SOURCE_VERSION_TOO_LARGE'
    ? 'SOURCE_VERSION_TOO_LARGE'
    : 'SOURCE_VERSION_READ_FAILED';
}

/**
 * A failed immutable source read is reportable: a partial checkout records
 * the omission with the stage that failed instead of failing the checkout.
 */
function toSourceReadSkipped(
  entry: TransportSourceManifestEntry,
  diagnostic: string,
): FlowSkippedObject {
  return {
    object: `${entry.object.type}/${entry.object.name}`,
    component: entry.component.id,
    diagnostic,
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
    stage: 'source',
  };
}

function isMetadataSnapshotEntry(entry: TransportSourceManifestEntry): boolean {
  // Owner-resolved entries (e.g. an explicit-evidence LIMU/MESS row resolved
  // to its R3TR/MSAG owner) must be classified by the materialized repository
  // object, not the original CTS leaf type — grouping and loading already use
  // the same materialized identity.
  const materialized = entry.repositoryObject ?? entry.object;
  const objectType = materialized.type.trim().toUpperCase().split('/')[0] ?? '';
  return (
    METADATA_SNAPSHOT_OBJECT_TYPES.has(objectType) &&
    entry.component.id === 'metadata' &&
    entry.changeKind === 'metadata-snapshot' &&
    entry.exact === false &&
    entry.diagnostic?.code === 'METADATA_SNAPSHOT_ACTIVE_HEAD'
  );
}

function isMetadataSnapshotGroup(
  entries: readonly TransportSourceManifestEntry[],
): boolean {
  return entries.length > 0 && entries.every(isMetadataSnapshotEntry);
}

function metadataSnapshotCaveat(
  entry: TransportSourceManifestEntry,
): FlowSkippedObject {
  // The caveat evidences the materialized repository object: for
  // owner-resolved rows (LIMU/MESS → R3TR/MSAG) the snapshot evidence is
  // about the owning object that was actually materialized, not the CTS leaf.
  const materialized = entry.repositoryObject ?? entry.object;
  return {
    object: `${materialized.type}/${materialized.name}`,
    component: entry.component.id,
    diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
  };
}

function omissionDiagnostic(entry: TransportSourceManifestEntry): string {
  return (
    entry.diagnostic?.code ??
    (isUnsupportedEntry(entry) ? 'UNSUPPORTED' : 'MANIFEST_INEXACT')
  );
}

function materializedObject(entry: TransportSourceManifestEntry) {
  return entry.repositoryObject ?? entry.object;
}

function manifestSubtypeConflictError(
  object: string,
  leftSubtype: string,
  rightSubtype: string,
): AdtFlowError {
  const subtypes: readonly [string, string] =
    compareStrings(leftSubtype, rightSubtype) <= 0
      ? [leftSubtype, rightSubtype]
      : [rightSubtype, leftSubtype];
  return new AdtFlowError(
    'invalid_input',
    'Manifest entries disagree on the ADT subtype for one object.',
    {
      diagnostic: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
      object,
      subtypes,
    },
  );
}

function assertNoSubtypeConflictDiagnostics(
  entries: readonly TransportSourceManifestEntry[],
): void {
  for (const entry of entries) {
    if (!isRepositoryObjectSubtypeConflictDiagnostic(entry.diagnostic)) {
      continue;
    }
    const { object, subtypes } = entry.diagnostic.details;
    throw manifestSubtypeConflictError(object, subtypes[0], subtypes[1]);
  }
}

function selectedVersion(
  entry: TransportSourceManifestEntry,
  mode: 'base' | 'head',
): SourceVersionRef | undefined {
  if (isRepositoryObjectSubtypeConflictDiagnostic(entry.diagnostic)) {
    const { object, subtypes } = entry.diagnostic.details;
    throw manifestSubtypeConflictError(object, subtypes[0], subtypes[1]);
  }
  if (!entry.exact && (!isDerivedEntry(entry) || isTextPoolEntry(entry))) {
    throw new AdtFlowError(
      'manifest_inexact',
      'Source history did not prove an exact transport boundary.',
      {
        object: `${entry.object.type}/${entry.object.name}`,
        component: entry.component.id,
        diagnostic: entry.diagnostic?.code,
      },
    );
  }
  if (mode === 'base') {
    if (
      entry.changeKind !== 'added' &&
      (entry.base === undefined || entry.base.id === undefined)
    ) {
      throw new AdtFlowError(
        'manifest_inexact',
        'Source history is missing the required base boundary version.',
        {
          object: `${entry.object.type}/${entry.object.name}`,
          component: entry.component.id,
          changeKind: entry.changeKind,
        },
      );
    }
    return entry.base;
  }
  if (entry.changeKind === 'deleted') return undefined;
  if (entry.head === undefined || entry.head.id === undefined) {
    throw new AdtFlowError(
      'manifest_inexact',
      'Source history is missing the required head boundary version.',
      {
        object: `${entry.object.type}/${entry.object.name}`,
        component: entry.component.id,
        changeKind: entry.changeKind,
      },
    );
  }
  return entry.head;
}

interface IdentityGroup {
  identity: FlowObjectIdentity;
  entries: TransportSourceManifestEntry[];
  /**
   * Components proven absent at the requested scope boundary for this
   * object: they must never be preserved from a previous checkout, because
   * the proof says the component did not exist there (a later transport
   * created it). Distinct from merely unselected components.
   */
  absentComponents: ReadonlySet<string>;
}

/** Shared empty absence set: most objects prove no component absent. */
const NO_ABSENT_COMPONENTS: ReadonlySet<string> = new Set();

function groupByCanonicalIdentity(
  entries: readonly TransportSourceManifestEntry[],
  config: FlowConfig,
): Map<string, IdentityGroup> {
  const grouped = new Map<string, IdentityGroup>();
  for (const entry of entries) {
    const identity = foldLegacyAbapGitIdentity(
      materializedObject(entry),
      config,
    );
    const group = grouped.get(identity.canonical) ?? {
      identity,
      entries: [],
      absentComponents: NO_ABSENT_COMPONENTS,
    };
    group.entries.push(entry);
    // Preserve the more specific ADT subtype when any entry in the group
    // carries one (e.g. 'PROG/I' wins over undefined) so loadObject routes
    // includes to AdkInclude instead of the default AdkProgram. Two entries
    // that disagree on an explicit subtype are a contradictory manifest —
    // programs and includes share the R3TR PROG namespace and one canonical
    // materializes exactly one object — so they fail loudly instead of
    // silently routing one of them to the wrong model.
    if (
      identity.adtType &&
      group.identity.adtType &&
      identity.adtType !== group.identity.adtType
    ) {
      throw manifestSubtypeConflictError(
        identity.canonical,
        group.identity.adtType,
        identity.adtType,
      );
    }
    if (identity.adtType && !group.identity.adtType) {
      group.identity = { ...group.identity, adtType: identity.adtType };
    }
    grouped.set(identity.canonical, group);
  }
  return grouped;
}

function groupEntries(
  entries: readonly TransportSourceManifestEntry[],
  config: FlowConfig,
): Array<IdentityGroup> {
  return [...groupByCanonicalIdentity(entries, config).values()]
    .map((group) => {
      group.entries.sort((left, right) =>
        compareStrings(left.component.id, right.component.id),
      );
      return { ...group, entries: group.entries };
    })
    .sort((left, right) =>
      compareStrings(left.identity.canonical, right.identity.canonical),
    );
}

const ACTIVE_VERSION_ID = '00000';

function isMutableVersion(versionId: string): boolean {
  return versionId === ACTIVE_VERSION_ID;
}

function descriptorSelectionMatches(
  descriptor: ObjectDescriptor,
  component: string,
  version: SourceVersionRef,
): boolean {
  if (isMutableVersion(version.id)) return false;
  return descriptor.selections.some(
    (selection) =>
      selection.component === component &&
      selection.versionId === version.id &&
      selection.sourceUri === version.sourceUri,
  );
}

async function cachedSource(
  root: string,
  descriptor: ObjectDescriptor,
  component: string,
): Promise<string | undefined> {
  const owned = descriptor.ownedFiles.find(
    (file) => file.role === 'source' && file.sourceComponent === component,
  );
  if (!owned) return undefined;
  const content = await readText(root, owned.path);
  return content !== undefined && sha256(content) === owned.hash
    ? content
    : undefined;
}

function ownedFile(file: MaterializedFormatFile): OwnedFile {
  if (file.role === 'source') {
    return {
      path: file.path,
      hash: sha256(file.content),
      role: 'source',
      sourceComponent: file.sourceComponent,
    };
  }
  return {
    path: file.path,
    hash: sha256(file.content),
    role: 'metadata',
  };
}

async function exactHeadFastPath(
  root: string,
  transports: readonly string[],
  configDigest: string,
  formatDigest: string,
  format: FormatPlugin,
): Promise<
  | {
      descriptorPaths: string[];
      ownedPaths: string[];
      scopeTransports: string[];
    }
  | undefined
> {
  const requestedPaths = transports.map(transportDescriptorPath);
  const requestedDescriptors = await Promise.all(
    requestedPaths.map((path) =>
      readDescriptor(root, path, transportDescriptorSchema),
    ),
  );
  if (
    requestedDescriptors.some(
      (descriptor) =>
        descriptor?.configDigest !== configDigest ||
        descriptor.formatDigest !== formatDigest ||
        // A descriptor without inventory cannot prove its objects'
        // source transports still match — the fast path must skip it
        // rather than silently trusting an unverifiable cache entry.
        descriptor.inventory === undefined ||
        // Pre-component-audit descriptors cannot prove that no exact deleted
        // component was omitted from the transport record. Force one full
        // checkout so the descriptor is rewritten with explicit evidence.
        descriptor.componentDeletions === undefined ||
        descriptor.subtypeConflictAudit !== true ||
        stableJson(descriptor.requestedTransports) !== stableJson(transports) ||
        // Note descriptors must be rebuilt and validated on every head
        // checkout: a deleted or corrupted `.adt/notes/<note>.json` must
        // never hide behind the descriptor-only fast path.
        hasNoteInventory(descriptor),
    )
  ) {
    return undefined;
  }

  const initialDescriptors = requestedDescriptors as TransportDescriptor[];
  const scopeTransports = initialDescriptors[0]?.scopeTransports;
  if (
    !scopeTransports ||
    initialDescriptors.some(
      (descriptor) =>
        stableJson(descriptor.scopeTransports) !==
          stableJson(scopeTransports) ||
        transports.some(
          (transport) => !descriptor.scopeTransports.includes(transport),
        ),
    )
  ) {
    return undefined;
  }
  const transportPaths = scopeTransports.map(transportDescriptorPath);
  const descriptors = await Promise.all(
    transportPaths.map((path) =>
      readDescriptor(root, path, transportDescriptorSchema),
    ),
  );
  if (
    descriptors.some(
      (descriptor, index) =>
        !descriptor ||
        descriptor.incomplete === true ||
        descriptor.configDigest !== configDigest ||
        descriptor.formatDigest !== formatDigest ||
        descriptor.inventory === undefined ||
        descriptor.componentDeletions === undefined ||
        descriptor.subtypeConflictAudit !== true ||
        stableJson(descriptor.requestedTransports) !== stableJson(transports) ||
        stableJson(descriptor.scopeTransports) !==
          stableJson(scopeTransports) ||
        descriptor.inventory.some(
          (object) => object.sourceTransport !== scopeTransports[index],
        ) ||
        // A NOTE row carried by any scope member (e.g. a scoped task under
        // the requested parent transport) forces the full path so note
        // descriptors are rebuilt and validated too.
        hasNoteInventory(descriptor),
    )
  ) {
    return undefined;
  }
  const validDescriptors = descriptors as TransportDescriptor[];
  const objectPaths = [
    ...new Set(validDescriptors.flatMap((d) => d.objects)),
  ].sort(compareStrings);
  const ownedPaths: string[] = [];
  for (const path of objectPaths) {
    const descriptor = await readDescriptor(root, path, objectDescriptorSchema);
    if (
      descriptor?.requiresInventoryRefresh === true ||
      (descriptor?.caveats?.length ?? 0) > 0 ||
      descriptor?.configDigest !== configDigest ||
      descriptor.formatDigest !== formatDigest ||
      descriptor.selections.some((selection) =>
        isMutableVersion(selection.versionId),
      )
    ) {
      return undefined;
    }
    const expectedPath = objectDescriptorPath(descriptor.identity);
    if (path !== expectedPath) {
      return undefined;
    }
    descriptor.ownedFiles = filterOwnedFiles(
      descriptor.ownedFiles,
      descriptor.identity,
      format,
    );
    if (!(await verifyOwnedHashes(root, descriptor.ownedFiles))) {
      return undefined;
    }
    ownedPaths.push(...descriptor.ownedFiles.map((file) => file.path));
  }
  ownedPaths.sort(compareStrings);
  return {
    descriptorPaths: [...transportPaths, ...objectPaths].sort(compareStrings),
    ownedPaths,
    scopeTransports,
  };
}

/** Descriptor path of the orphaned AFF sibling for one program name. */
function progPxDescriptorPath(name: string): string {
  return objectDescriptorPath(
    orphanedProgPxIdentity({ pgmid: 'R3TR', type: 'PROG', name }),
  );
}

/** Record REPT/PROG/PX inventory rows as supersession evidence. */
function collectInventoryProgPx(
  inventory: readonly { type: string; name: string }[],
  superseded: Set<string>,
): void {
  for (const row of inventory) {
    const type = row.type.trim().toUpperCase();
    if (type === 'REPT' || type === 'PROG/PX') {
      superseded.add(row.name.trim().toUpperCase());
    }
  }
}

/** Record the supersession evidence one scoped object descriptor carries. */
function collectSupersessionEvidence(
  descriptor: ObjectDescriptor,
  superseded: Set<string>,
): void {
  if (descriptor.identity.type.toUpperCase() !== 'PROG') return;
  if (
    descriptor.state === 'deleted' ||
    descriptor.selections.some((selection) =>
      PROG_TEXT_POOL_COMPONENTS.has(selection.component),
    )
  ) {
    superseded.add(descriptor.identity.name.toUpperCase());
  }
}

/** Whether any superseded program still has a live orphaned PX descriptor. */
async function hasLiveOrphanForPrograms(
  root: string,
  programs: ReadonlySet<string>,
): Promise<boolean> {
  for (const name of programs) {
    const pxDescriptor = await readDescriptor(
      root,
      progPxDescriptorPath(name),
      objectDescriptorSchema,
    );
    if (pxDescriptor && pxDescriptor.state !== 'deleted') return true;
  }
  return false;
}

/** Collect supersession evidence from the scoped transport inventories. */
async function collectTransportSupersession(
  root: string,
  descriptorPaths: readonly string[],
  superseded: Set<string>,
): Promise<void> {
  for (const path of descriptorPaths.filter((item) =>
    item.startsWith('.adt/tr/'),
  )) {
    const transport = await readDescriptor(
      root,
      path,
      transportDescriptorSchema,
    );
    if (transport) {
      collectInventoryProgPx(transport.inventory ?? [], superseded);
    }
  }
}

/** Collect supersession evidence from the scoped object descriptors. */
async function collectObjectSupersession(
  root: string,
  descriptorPaths: readonly string[],
  superseded: Set<string>,
): Promise<void> {
  for (const path of descriptorPaths.filter(
    (item) => !item.startsWith('.adt/tr/'),
  )) {
    const descriptor = await readDescriptor(root, path, objectDescriptorSchema);
    if (descriptor) collectSupersessionEvidence(descriptor, superseded);
  }
}

/**
 * The exact-head fast path must yield exactly when this checkout would
 * supersede a live orphaned AFF `R3TR/PROG/PX` descriptor: a scoped PROG
 * descriptor tombstoned, carrying text-pool selections, or a scoped
 * inventory `REPT`/`PROG/PX` row for the same program. Orphans outside that
 * supersession scope stay recoverable islands and keep the fast path.
 */
async function hasOrphanedProgPxDescriptor(
  root: string,
  descriptorPaths: readonly string[],
): Promise<boolean> {
  const superseded = new Set<string>();
  await collectTransportSupersession(root, descriptorPaths, superseded);
  await collectObjectSupersession(root, descriptorPaths, superseded);
  return hasLiveOrphanForPrograms(root, superseded);
}

/**
 * Whether any program this exact-head checkout materializes still carries a
 * live orphaned AFF `R3TR/PROG/PX` descriptor with a text-pool `.properties`
 * family: the full checkout must run so the family folds into the legacy
 * `.prog.xml` replacement instead of staying an unreferenced island.
 */
async function hasFoldableTextPoolOrphan(
  root: string,
  ownedPaths: readonly string[],
  format: FormatPlugin,
): Promise<boolean> {
  if (!format.parseFilename) return false;
  const programs = new Set<string>();
  for (const path of ownedPaths) {
    const parsed = format.parseFilename(basename(path));
    if (parsed?.type.toUpperCase() === 'PROG') {
      programs.add(parsed.name.toUpperCase());
    }
  }
  for (const name of programs) {
    const descriptor = await readDescriptor(
      root,
      progPxDescriptorPath(name),
      objectDescriptorSchema,
    );
    if (!descriptor || descriptor.state === 'deleted') continue;
    const foldable = descriptor.ownedFiles.some((file) => {
      const parsed = format.parseFilename?.(basename(file.path));
      return parsed !== undefined && isProgTextPoolFilename(parsed);
    });
    if (foldable) return true;
  }
  return false;
}

function buildObjectFileIndex(
  files: string[],
  format: FormatPlugin,
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  if (!format.parseFilename) return index;
  for (const path of files) {
    const parsed = format.parseFilename?.(basename(path));
    if (!parsed) continue;
    const key = `${parsed.type.toUpperCase()}/${parsed.name.toUpperCase()}`;
    const list = index.get(key);
    if (list) list.push(path);
    else index.set(key, [path]);
  }
  return index;
}

/**
 * abapGit/AFF payload files for a PROG/PX text pool use the `.prog` filename
 * family, while the ADT object identity remains PROG/PX. Keep that filename
 * ownership projection separate from repository object identity and from the
 * metadata-only `.adt` descriptor identity.
 */
function formatFileOwnershipType(identity: FlowObjectIdentity): string {
  const type = repositoryType(identity.pgmid, identity.type).toUpperCase();
  return type === 'PROG/PX' ? 'PROG' : type;
}

function formatFileOwnershipKey(identity: FlowObjectIdentity): string {
  return `${formatFileOwnershipType(identity)}/${identity.name.toUpperCase()}`;
}

function isOwnedRepositoryPath(
  path: string,
  identity: FlowObjectIdentity,
  format: FormatPlugin,
): boolean {
  const parseFilename = format.parseFilename;
  if (!parseFilename) return true;
  const parsed = parseFilename(basename(path));
  if (!parsed) return true;
  const expectedType = repositoryType(
    identity.pgmid,
    identity.type,
  ).toUpperCase();
  const expectedName = identity.name.toUpperCase();
  const matchesName = parsed.name.toUpperCase() === expectedName;
  const isTextPoolFile = isProgTextPoolFilename(parsed);
  if (expectedType === 'PROG/PX') {
    return matchesName && isTextPoolFile;
  }
  if (expectedType === 'PROG' && isTextPoolFile) return false;
  return parsed.type.toUpperCase() === expectedType && matchesName;
}

function filterOwnedFiles(
  files: readonly OwnedFile[],
  identity: FlowObjectIdentity,
  format: FormatPlugin,
): OwnedFile[] {
  return files.filter((file) =>
    isOwnedRepositoryPath(file.path, identity, format),
  );
}

function filterOwnedPaths(
  paths: readonly string[],
  identity: FlowObjectIdentity,
  format: FormatPlugin,
): string[] {
  return paths.filter((path) => isOwnedRepositoryPath(path, identity, format));
}

async function reuseIndexedGroup(
  root: string,
  identity: FlowObjectIdentity,
  descriptorPath: string,
  previous: ObjectDescriptor,
): Promise<DesiredFile[]> {
  const desired: DesiredFile[] = [];
  const contents = await Promise.all(
    previous.ownedFiles.map((file) => readText(root, file.path)),
  );
  for (const [index, file] of previous.ownedFiles.entries()) {
    const content = contents[index];
    if (content === undefined) {
      throw new AdtFlowError(
        'working_tree_diverged',
        'An indexed file is missing from the working tree.',
        { object: identity.canonical, path: file.path },
      );
    }
    if (file.role === 'source') {
      desired.push({
        path: file.path,
        content,
        role: 'source',
        sourceComponent: file.sourceComponent,
        owner: identity.canonical,
      });
    } else {
      desired.push({
        path: file.path,
        content,
        role: 'metadata',
        owner: identity.canonical,
      });
    }
  }
  desired.push({
    path: descriptorPath,
    content: stableJson(previous),
    role: 'metadata',
    owner: identity.canonical,
  });
  return desired;
}

interface ProcessGroupContext {
  root: string;
  group: IdentityGroup;
  mode: 'base' | 'head';
  /** Partial checkouts record deterministic format omissions instead of failing. */
  partial: boolean;
  config: FlowConfig;
  configDigest: string;
  formatDigest: string;
  dependencies: FlowCheckoutDependencies;
  limiters: { metadata: Limiter; source: Limiter };
  maxSourceBytes: number;
  materialize: NonNullable<FormatPlugin['materialize']>;
  pending: {
    previous?: ObjectDescriptor;
    ownedPaths: string[];
    unownedMatching: string[];
  };
  hasApplicationComponentFilter: boolean;
  calls: { manifest: number; metadata: number; source: number };
}

interface GroupResult {
  desired: DesiredFile[];
  descriptorPaths: string[];
  ownedPaths: string[];
  reusedIndexedComponent: boolean;
  hasPresentObject?: boolean;
  excludedByApplicationComponent?: boolean;
  /** Per-path owner overrides for reconciliation bookkeeping. */
  ownedOwners?: Record<string, string>;
  /** Unowned files a tombstone retry left in place, for typed reporting. */
  skippedUnowned?: FlowSkippedObject[];
  /** Successfully materialized explicit inexact evidence. */
  caveats?: FlowSkippedObject[];
  /** Materialization failed with a deterministic format limitation. */
  formatUnsupported?: boolean;
  /** The materialization folded a hash-validated orphaned AFF text-pool
   * family into the legacy sources, so its `.prog.xml` replacement carries
   * the `<TPOOL>` evidence and the orphan can be reconciled.
   */
  injectedOrphanTextPool?: boolean;
  /** Immutable source retrieval failed for the selected components. */
  sourceReadOmitted?: boolean;
}

function emptyGroupResult(): GroupResult {
  return {
    desired: [],
    descriptorPaths: [],
    ownedPaths: [],
    reusedIndexedComponent: false,
  };
}

function buildTombstoneResult(
  ctx: ProcessGroupContext,
  identity: FlowObjectIdentity,
  descriptorPath: string,
): GroupResult {
  const { previous, ownedPaths, unownedMatching } = ctx.pending;
  const tombstone = createTombstoneDescriptor(
    identity,
    previous,
    ctx.configDigest,
    ctx.formatDigest,
  );
  return {
    desired: [
      {
        path: descriptorPath,
        content: stableJson(tombstone),
        role: 'metadata',
        owner: identity.canonical,
      },
    ],
    descriptorPaths: [descriptorPath],
    ownedPaths,
    skippedUnowned: unownedMatching.map((_path) => ({
      object: identity.canonical,
      component: 'files',
      diagnostic: 'DELETION_OWNERSHIP_NOT_RECORDED',
    })),
    reusedIndexedComponent: false,
  };
}

interface GroupSelections {
  presentSelections: {
    entry: TransportSourceManifestEntry;
    version: SourceVersionRef;
  }[];
  exactIndexedSelection: boolean;
  hasDeletions: boolean;
}

function indexedPackageMatches(
  previous: ObjectDescriptor,
  group: ProcessGroupContext['group'],
): boolean {
  const previousPackage = previous.packagePath.at(-1)?.trim().toUpperCase();
  if (!previousPackage) return true;
  return group.entries.every(({ object }) => {
    const packageName = object.packageName?.trim().toUpperCase();
    return !packageName || packageName === previousPackage;
  });
}

function buildGroupSelections(
  group: ProcessGroupContext['group'],
  mode: 'base' | 'head',
  previous: ObjectDescriptor | undefined,
  configDigest: string,
  formatDigest: string,
): GroupSelections {
  const { entries } = group;
  const selections = entries.map((entry) => ({
    entry,
    version: selectedVersion(entry, mode),
  }));
  const presentSelections = selections.filter(
    (
      selection,
    ): selection is {
      entry: TransportSourceManifestEntry;
      version: SourceVersionRef;
    } => selection.version !== undefined,
  );

  const previousDescriptor = previous;
  const exactIndexedSelection =
    previousDescriptor?.state === 'present' &&
    previousDescriptor.configDigest === configDigest &&
    previousDescriptor.formatDigest === formatDigest &&
    indexedPackageMatches(previousDescriptor, group) &&
    previousDescriptor.selections.length === presentSelections.length &&
    presentSelections.every(({ entry, version }) =>
      descriptorSelectionMatches(
        previousDescriptor,
        entry.component.id,
        version,
      ),
    );

  return {
    presentSelections,
    exactIndexedSelection,
    hasDeletions: entries.some((entry) => entry.changeKind === 'deleted'),
  };
}

async function reuseGroupIfExact(
  ctx: ProcessGroupContext,
  identity: FlowObjectIdentity,
  descriptorPath: string,
): Promise<GroupResult> {
  const { previous, ownedPaths } = ctx.pending;
  if (!previous) {
    throw new AdtFlowError(
      'internal_error',
      'Indexed reuse invoked without a previous descriptor.',
      { object: identity.canonical },
    );
  }
  const desired = await reuseIndexedGroup(
    ctx.root,
    identity,
    descriptorPath,
    previous,
  );
  return {
    desired,
    descriptorPaths: [descriptorPath],
    ownedPaths,
    reusedIndexedComponent: true,
    hasPresentObject: true,
  };
}

interface LoadedSources {
  sources: Record<string, string>;
  reusedIndexedSource: boolean;
}

async function loadObjectSources(
  ctx: ProcessGroupContext,
  presentSelections: GroupSelections['presentSelections'],
): Promise<LoadedSources> {
  const { root, limiters, maxSourceBytes, dependencies, calls, pending } = ctx;
  const { previous } = pending;
  const sources: Record<string, string> = {};
  let reusedIndexedSource = false;
  const outcomes = await Promise.allSettled(
    presentSelections.map(async ({ entry, version }) => {
      if (
        previous &&
        descriptorSelectionMatches(previous, entry.component.id, version)
      ) {
        const cached = await cachedSource(root, previous, entry.component.id);
        if (cached !== undefined) {
          sources[entry.component.id] = cached;
          reusedIndexedSource = true;
          return;
        }
      }
      calls.source += 1;
      sources[entry.component.id] = await limiters.source.run(() =>
        dependencies.readSource(version, maxSourceBytes, {
          object: ctx.group.identity.canonical,
          component: entry.component.id,
        }),
      );
    }),
  );
  const rejections = outcomes.filter(
    (outcome): outcome is PromiseRejectedResult =>
      outcome.status === 'rejected',
  );
  // Concurrent reads reject independently: a recoverable source-read
  // failure must never mask a fail-closed one (cancellation, protocol,
  // invalid argument), so the fail-closed classification wins.
  const failClosedRejection = rejections.find(
    (rejection) => !isSourceRetrievalFailure(rejection.reason),
  );
  if (failClosedRejection !== undefined) throw failClosedRejection.reason;
  if (rejections.length > 0) throw rejections[0].reason;
  return { sources, reusedIndexedSource };
}

interface MaterializedInput {
  model: FlowObjectModel;
  sources: Record<string, string>;
  presentSelections: GroupSelections['presentSelections'];
  reusedIndexedSource: boolean;
  /** The materialization folded an orphaned AFF text-pool family. */
  injectedOrphanTextPool?: boolean;
}

/** Several owner-resolved rows can collapse onto one materialized object;
 * identical caveat evidence is recorded once. */
function uniqueByKey<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function descriptorSnapshotCaveats(
  entries: readonly TransportSourceManifestEntry[],
): ObjectDescriptor['caveats'] {
  const caveats = uniqueByKey(
    entries.filter(isMetadataSnapshotEntry).map((entry) => ({
      component: entry.component.id,
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      ...(entry.sourceTransport
        ? { sourceTransport: entry.sourceTransport }
        : {}),
    })),
    (caveat) =>
      JSON.stringify([
        caveat.component,
        caveat.diagnostic,
        caveat.sourceTransport ?? '',
      ]),
  );
  return caveats.length > 0 ? caveats : undefined;
}

interface MaterializedResultInput {
  packagePath: string[];
  presentSelections: GroupSelections['presentSelections'];
  reusedIndexedSource: boolean;
  injectedOrphanTextPool?: boolean;
}

async function buildResultFromMaterializedFiles(
  ctx: ProcessGroupContext,
  input: MaterializedResultInput,
  materializedFiles: readonly MaterializedFormatFile[],
): Promise<GroupResult> {
  const { packagePath, presentSelections, reusedIndexedSource } = input;
  const { group, configDigest, formatDigest, pending } = ctx;
  const { identity } = group;
  const descriptorPath = objectDescriptorPath(identity);
  const preserved = await preserveUnselectedClassComponents({
    root: ctx.root,
    identity,
    format: ctx.dependencies.format,
    selectedComponents: new Set(
      group.entries.map((entry) => entry.component.id),
    ),
    // Proven-absent components must not ride the preservation path: the
    // manifest proved they did not exist at this boundary, so their stale
    // files and saved selections are dropped instead of carried forward.
    absentComponents: group.absentComponents,
    existingPaths: pending.ownedPaths,
    files: [...materializedFiles],
    previous: pending.previous,
    legacyProgTextPool:
      identity.type.toUpperCase() === 'PROG' &&
      isLegacyAbapGitFormat(ctx.config),
    legacyClasTextPool:
      identity.type.toUpperCase() === 'CLAS' &&
      isLegacyAbapGitFormat(ctx.config),
  });
  preserved.files.sort((left, right) => compareStrings(left.path, right.path));
  const files = preserved.files;
  const desired: DesiredFile[] = files.map((file) => ({
    ...file,
    owner: identity.canonical,
  }));
  const ownedFiles = files
    .map(ownedFile)
    .sort((left, right) => compareStrings(left.path, right.path));
  const snapshotCaveats = descriptorSnapshotCaveats(group.entries);
  const descriptor: ObjectDescriptor = {
    schemaVersion: 1,
    formatVersion: 1,
    identity: {
      canonical: identity.canonical,
      pgmid: identity.pgmid,
      type: identity.type,
      name: identity.name,
    },
    state: 'present',
    // Provenance is only claimed when every owned file was materialized at
    // this boundary: a partial re-materialization retains unselected parts
    // from the previous descriptor at their own boundary, and stamping the
    // current mode over them would authorize a later fold to inject their
    // stale content into a same-mode legacy checkout.
    ...(preserved.selections.length === 0 ? { checkoutMode: ctx.mode } : {}),
    packagePath,
    selections: [
      ...presentSelections.map(({ entry, version }) => ({
        component: entry.component.id,
        versionId: version.id,
        sourceUri: version.sourceUri,
      })),
      ...preserved.selections,
    ].sort((left, right) => compareStrings(left.component, right.component)),
    ownedFiles,
    ...(snapshotCaveats ? { caveats: snapshotCaveats } : {}),
    configDigest,
    formatDigest,
  };
  desired.push({
    path: descriptorPath,
    content: stableJson(descriptor),
    role: 'metadata',
    owner: identity.canonical,
  });
  return {
    desired,
    descriptorPaths: [descriptorPath],
    ownedPaths: pending.ownedPaths,
    reusedIndexedComponent: reusedIndexedSource,
    hasPresentObject: true,
    ...(input.injectedOrphanTextPool ? { injectedOrphanTextPool: true } : {}),
  };
}

/** Serialize option key carrying the preserved object XML metadata content. */
const PRESERVED_PROG_XML_OPTION = 'preservedProgXml';
const PROG_TPOOL_PRESERVE_TITLE_OPTION = 'progTpoolPreserveTitle';
const PRESERVED_CLAS_XML_OPTION = 'preservedClasXml';

function materializeFormatOptions(
  ctx: ProcessGroupContext,
  preservedProgXml: string | undefined,
  preservedClasXml: string | undefined,
): FlowConfig['format']['options'] {
  // A base-boundary checkout must not stamp the live (head) description into
  // `<TPOOL>`: the existing report title is preserved instead.
  const preserveTitle =
    ctx.mode === 'base' &&
    ctx.group.identity.type.toUpperCase() === 'PROG' &&
    isLegacyAbapGitFormat(ctx.config);
  // Reserved preservation keys only ever come from workspace-owned XML
  // derived above; never inherit a configured external value, which could
  // copy another object's text-pool entries into this checkout.
  const baseOptions = { ...ctx.config.format.options };
  delete baseOptions[PRESERVED_PROG_XML_OPTION];
  delete baseOptions[PRESERVED_CLAS_XML_OPTION];
  if (
    preservedProgXml === undefined &&
    preservedClasXml === undefined &&
    !preserveTitle
  ) {
    return baseOptions;
  }
  return {
    ...baseOptions,
    ...(preservedProgXml !== undefined
      ? { [PRESERVED_PROG_XML_OPTION]: preservedProgXml }
      : {}),
    ...(preserveTitle ? { [PROG_TPOOL_PRESERVE_TITLE_OPTION]: true } : {}),
    ...(preservedClasXml !== undefined
      ? { [PRESERVED_CLAS_XML_OPTION]: preservedClasXml }
      : {}),
  };
}

function isOwnedXmlPath(
  ctx: ProcessGroupContext,
  ownerType: LegacyTextPoolOwner,
  path: string,
): boolean {
  const parsed = ctx.dependencies.format.parseFilename?.(basename(path));
  return (
    parsed?.type.toUpperCase() === ownerType &&
    parsed.extension === 'xml' &&
    parsed.name.toUpperCase() === ctx.group.identity.name.toUpperCase()
  );
}

/**
 * Candidate paths of the owner's owned `<name>.<owner>.xml`. Deleted and
 * omitted descriptors own no files; unindexed workspaces rely on the adopted
 * ownership paths recorded during indexing.
 */
function preservedXmlPaths(
  ctx: ProcessGroupContext,
  ownerType: LegacyTextPoolOwner,
): string[] {
  const previous = ctx.pending.previous;
  if (previous && previous.state !== 'present') return [];
  return [
    ...new Set(
      ctx.pending.ownedPaths.filter((path) =>
        isOwnedXmlPath(ctx, ownerType, path),
      ),
    ),
  ];
}

/**
 * Content of the owner's owned `<name>.<owner>.xml` in legacy abapgit mode.
 * Its `<TPOOL>` items carry the text-pool categories the current explicit
 * selection does not cover. The read refuses symlinked paths and fails
 * closed when a recorded metadata file disappeared before preservation.
 */
async function preservedXmlContent(
  ctx: ProcessGroupContext,
  ownerType: LegacyTextPoolOwner,
): Promise<string | undefined> {
  if (
    ctx.group.identity.type.toUpperCase() !== ownerType ||
    !isLegacyAbapGitFormat(ctx.config)
  ) {
    return undefined;
  }
  const label = ownerType === 'PROG' ? 'program' : 'class';
  const paths = preservedXmlPaths(ctx, ownerType);
  if (paths.length === 0) return undefined;
  if (paths.length > 1) {
    throw new AdtFlowError(
      'path_collision',
      `The ${label} has ambiguous legacy metadata candidates.`,
      { object: ctx.group.identity.canonical, paths },
    );
  }
  const xmlPath = paths[0];
  if (xmlPath === undefined) return undefined;
  const content = await readRegularText(ctx.root, xmlPath);
  if (content !== undefined) return content;
  if (ctx.pending.previous?.state === 'present') {
    throw new AdtFlowError(
      'working_tree_diverged',
      `An owned ${label} metadata file disappeared before preservation.`,
      { object: ctx.group.identity.canonical, path: xmlPath },
    );
  }
  return undefined;
}

async function buildMaterializedResult(
  ctx: ProcessGroupContext,
  input: MaterializedInput,
): Promise<GroupResult> {
  const { model, sources } = input;
  const { group, materialize } = ctx;
  const { identity } = group;
  // Rows sent to the formatter: the selections the group materialized from,
  // or every row for metadata-only groups (snapshot, component absence).
  const formatSkippedEntries =
    input.presentSelections.length > 0
      ? input.presentSelections.map(({ entry }) => entry)
      : group.entries;
  const preservedProgXml = await preservedXmlContent(ctx, 'PROG');
  const preservedClasXml = await preservedXmlContent(ctx, 'CLAS');
  let materialized: FormatMaterializationResult;
  try {
    materialized = await materialize({
      object: model.object,
      objectType: repositoryType(identity.pgmid, identity.type),
      packagePath: model.packagePath,
      sources,
      formatOptions: materializeFormatOptions(
        ctx,
        preservedProgXml,
        preservedClasXml,
      ),
    });
  } catch (error) {
    // A deterministic format limitation is a reportable omission for partial
    // checkouts, while non-partial callers keep the fail-closed contract.
    if (ctx.partial && error instanceof FormatMaterializationError) {
      const diagnostic = formatOmissionDiagnostic(error.code);
      if (diagnostic) {
        return {
          ...emptyGroupResult(),
          // Keeping ownedPaths empty preserves a previously materialized
          // object's files: owned-but-not-desired paths are removal
          // candidates, and the present descriptor stays the authoritative
          // file map for the next checkout.
          skippedUnowned: formatSkippedEntries.map((entry) =>
            toFormatUnsupportedSkipped(entry, diagnostic),
          ),
          formatUnsupported: true,
        };
      }
    }
    throw error;
  }
  return buildResultFromMaterializedFiles(
    ctx,
    {
      packagePath: model.packagePath,
      presentSelections: input.presentSelections,
      reusedIndexedSource: input.reusedIndexedSource,
      ...(input.injectedOrphanTextPool ? { injectedOrphanTextPool: true } : {}),
    },
    materialized.files,
  );
}

async function maybeSkipByAppComponent(
  ctx: ProcessGroupContext,
): Promise<GroupResult | undefined> {
  if (!ctx.hasApplicationComponentFilter) return undefined;

  const { group, dependencies, limiters, pending, calls } = ctx;
  const model = await limiters.metadata.run(() =>
    dependencies.loadObject(group.identity),
  );
  calls.metadata += model.metadataCalls ?? 1;
  if (isApplicationComponentExcluded(ctx.config, model)) {
    return {
      desired: [],
      descriptorPaths: [],
      ownedPaths: pending.ownedPaths,
      reusedIndexedComponent: false,
      excludedByApplicationComponent: true,
    };
  }
  return undefined;
}

function canReuseIncrementalBase(
  previous: ObjectDescriptor,
  ctx: ProcessGroupContext,
): boolean {
  if (previous.state !== 'present') return false;
  if (previous.configDigest !== ctx.configDigest) return false;
  if (previous.formatDigest !== ctx.formatDigest) return false;
  return indexedPackageMatches(previous, ctx.group);
}

async function handleBaseEmptyGroup(
  ctx: ProcessGroupContext,
  identity: FlowObjectIdentity,
  descriptorPath: string,
): Promise<GroupResult> {
  const previous = ctx.pending.previous!;
  if (canReuseIncrementalBase(previous, ctx)) {
    return await reuseGroupIfExact(ctx, identity, descriptorPath);
  }
  return buildTombstoneResult(ctx, identity, descriptorPath);
}

const PROG_TEXT_POOL_COMPONENTS = new Set([
  'headings',
  'selections',
  'symbols',
]);

/** Source components carried by a legacy CLAS text pool, in selection order. */
const CLAS_TEXT_POOL_COMPONENTS = new Set(['symbols']);

/** Legacy folded owner types whose text pools the abapGit format owns. */
type LegacyTextPoolOwner = 'PROG' | 'CLAS';

/**
 * The legacy text-pool owner of a folded group: `PROG` or `CLAS` in legacy
 * abapGit mode, otherwise undefined. Both owners carry their absent
 * text-pool parts into the explicit sources so a boundary absence clears
 * stale `<TPOOL>` categories instead of preserving them.
 */
function legacyTextPoolOwnerType(
  ctx: ProcessGroupContext,
): LegacyTextPoolOwner | undefined {
  if (!isLegacyAbapGitFormat(ctx.config)) return undefined;
  const type = ctx.group.identity.type.toUpperCase();
  return type === 'PROG' || type === 'CLAS' ? type : undefined;
}

/**
 * Explicitly empty sources for text-pool parts that are ABSENT in the
 * checkout mode's boundary: deletions in `head`, additions in `base`.
 * Passing them as empty content makes the legacy `<TPOOL>` merge drop those
 * categories instead of preserving them, mirroring the AFF per-part removal.
 * Parts absent in the OPPOSITE direction keep their fetched boundary content
 * (a base-mode deletion materializes its historical text pool), so these
 * defaults must be spread BEFORE the loaded sources.
 */
function absentTextPoolSources(
  entries: readonly TransportSourceManifestEntry[],
  mode: 'base' | 'head',
  ownerType: LegacyTextPoolOwner,
): Record<string, string> {
  const components =
    ownerType === 'PROG'
      ? PROG_TEXT_POOL_COMPONENTS
      : CLAS_TEXT_POOL_COMPONENTS;
  const absentKind = mode === 'head' ? 'deleted' : 'added';
  const sources: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.changeKind !== absentKind) continue;
    if (!components.has(entry.component.id)) continue;
    sources[entry.component.id] = '';
  }
  return sources;
}

/**
 * Whether this folded legacy PROG/CLAS group must drop a text-pool category
 * that is absent at the requested boundary. Indexed reuse replays the
 * previous owned files verbatim and would keep the removed category inside
 * `.prog.xml`/`.clas.xml`, so such groups must always re-materialize.
 */
function hasPendingTextPoolCategoryRemoval(ctx: ProcessGroupContext): boolean {
  const ownerType = legacyTextPoolOwnerType(ctx);
  if (ownerType === undefined || ctx.pending.previous?.state !== 'present') {
    return false;
  }
  return (
    Object.keys(absentTextPoolSources(ctx.group.entries, ctx.mode, ownerType))
      .length > 0
  );
}

/**
 * Fold mode-absent text-pool components into the explicit sources as empty
 * content when the legacy abapgit format owns them.
 */
function withAbsentTextPoolSources(
  ctx: ProcessGroupContext,
  sources: Record<string, string>,
): Record<string, string> {
  const ownerType = legacyTextPoolOwnerType(ctx);
  if (ownerType === undefined) return sources;
  return {
    ...absentTextPoolSources(ctx.group.entries, ctx.mode, ownerType),
    ...sources,
  };
}

/**
 * The AFF text-pool sibling identity that legacy abapGit output folds away:
 * an `R3TR/PROG` group in legacy mode supersedes an earlier `R3TR/PROG/PX`
 * descriptor written by AFF output.
 */
function orphanedProgPxIdentity(
  identity: Pick<FlowObjectIdentity, 'pgmid' | 'name'> & { type: string },
): FlowObjectIdentity {
  return {
    ...identity,
    type: 'PROG/PX',
    canonical: `${identity.pgmid}/PROG/PX/${identity.name}`,
  };
}

/**
 * Fold a live orphaned AFF `R3TR/PROG/PX` text-pool family into the legacy
 * materialization sources. When a legacy checkout materializes only the main
 * program row (no `LIMU/REPT` evidence), the fresh `.prog.xml` would carry no
 * `<TPOOL>`; the orphaned `.prog.*.properties` family is then the only local
 * copy of the text pool. Reading it — hash-validated against the recorded AFF
 * ownership — and injecting it as `symbols`/`selections`/`headings` sources
 * lets the format plugin write the `<TPOOL>` into the replacement
 * `.prog.xml`, after which the orphan is tombstoned and removed without data
 * loss on mixed-mode workspaces.
 *
 * The fold engages only when the recorded family is unambiguous and
 * trustworthy: one file per text-pool part, every file hash-validated against
 * the recorded AFF ownership, and the descriptor's recorded checkout boundary
 * matching this checkout's mode — the family holds the content its checkout
 * materialized, so folding it across boundaries would mislabel the text pool.
 * A tampered, missing, symlinked, unknown, multi-language, boundary-mismatched,
 * or provenance-less (pre-existing) family stays an inert recoverable island
 * instead of blocking the checkout or losing data.
 */
async function orphanTextPoolFold(
  ctx: ProcessGroupContext,
): Promise<Record<string, string> | undefined> {
  const identity = ctx.group.identity;
  if (
    !isLegacyAbapGitFormat(ctx.config) ||
    identity.type.toUpperCase() !== 'PROG' ||
    identity.adtType !== undefined ||
    ctx.group.entries.some((entry) =>
      PROG_TEXT_POOL_COMPONENTS.has(entry.component.id),
    )
  ) {
    return undefined;
  }
  const orphanIdentity = orphanedProgPxIdentity(identity);
  const descriptor = await readDescriptor(
    ctx.root,
    objectDescriptorPath(orphanIdentity),
    objectDescriptorSchema,
  );
  if (
    !descriptor ||
    descriptor.state === 'deleted' ||
    descriptor.identity.canonical !== orphanIdentity.canonical ||
    descriptor.checkoutMode !== ctx.mode
  ) {
    return undefined;
  }
  const ownedFiles = filterOwnedFiles(
    descriptor.ownedFiles,
    orphanIdentity,
    ctx.dependencies.format,
  );
  const sources: Record<string, string> = {};
  for (const file of ownedFiles) {
    const parsed = ctx.dependencies.format.parseFilename?.(basename(file.path));
    const part = parsed ? progTextPoolSourceKey(parsed.suffix) : undefined;
    if (!part || part in sources) return undefined;
    let content: string | undefined;
    try {
      content = await readRegularText(ctx.root, file.path);
    } catch {
      // A missing, symlinked, or unreadable family file cannot be trusted as
      // the AFF text pool: keep the island instead of failing the checkout.
      return undefined;
    }
    if (content === undefined || sha256(content) !== file.hash) {
      return undefined;
    }
    sources[part] = content;
  }
  return Object.keys(sources).length > 0 ? sources : undefined;
}

/**
 * Recorded ownership must still match the working tree before reconciliation
 * removes anything. Each owned file is read through `readRegularText` —
 * refusing symlinked leaves and symlinked parent segments — and re-hashed:
 * a missing, tampered, or symlinked owned file fails closed instead of
 * clobbering uncommitted edits.
 */
async function assertReconcilableOwnership(
  ctx: ProcessGroupContext,
  identity: FlowObjectIdentity,
  descriptor: ObjectDescriptor,
): Promise<OwnedFile[]> {
  const ownedFiles = filterOwnedFiles(
    descriptor.ownedFiles,
    identity,
    ctx.dependencies.format,
  );
  for (const file of ownedFiles) {
    const content = await readRegularText(ctx.root, file.path);
    if (content === undefined || sha256(content) !== file.hash) {
      throw new AdtFlowError(
        'working_tree_diverged',
        'An indexed file differs from its recorded content hash.',
        { object: identity.canonical, path: file.path },
      );
    }
  }
  return ownedFiles;
}

/**
 * Whether this group's outcome settles the orphaned AFF sibling's fate:
 * either no present object was produced (whole-program tombstone or
 * boundary absence) or the materialization carried text-pool evidence into
 * the legacy files. A present object without text-pool evidence is the
 * REPS-only case: its `.prog.xml` carries no TPOOL, so removing the AFF
 * family would destroy the only local copy of the text pool instead of
 * folding it into the replacement.
 */
function supersedesOrphanedProgPx(
  ctx: ProcessGroupContext,
  result: GroupResult,
): boolean {
  return (
    result.hasPresentObject !== true ||
    result.injectedOrphanTextPool === true ||
    ctx.group.entries.some((entry) =>
      PROG_TEXT_POOL_COMPONENTS.has(entry.component.id),
    )
  );
}

/** Whether this processed group must reconcile its orphaned AFF sibling. */
function isProgPxReconciliationCandidate(
  ctx: ProcessGroupContext,
  result: GroupResult,
): boolean {
  return (
    isLegacyAbapGitFormat(ctx.config) &&
    ctx.group.identity.type.toUpperCase() === 'PROG' &&
    ctx.group.identity.adtType === undefined &&
    result.excludedByApplicationComponent !== true &&
    // A partial checkout that could not materialize the legacy replacement
    // (FORMAT_SOURCE_COMPONENT_UNSUPPORTED) kept the previous object: its
    // AFF text-pool files must survive until a replacement is written.
    result.formatUnsupported !== true &&
    // Same for a failed immutable source read: no replacement was written,
    // so folding away the orphaned AFF family would destroy the only local
    // copy of its text pool.
    result.sourceReadOmitted !== true &&
    supersedesOrphanedProgPx(ctx, result)
  );
}

/**
 * Legacy abapGit output reads `R3TR/PROG` only, so an AFF-era
 * `R3TR/PROG/PX` descriptor and its `.prog.*.properties` family become
 * unreferenced residue. When a legacy checkout processes the program —
 * materialized, tombstoned, or resolved empty at either boundary — validate
 * the recorded AFF ownership and fold the orphaned descriptor into the same
 * atomic plan: tombstone the descriptor and remove its owned files. The
 * tombstone persists through `desired` only; the transport descriptor's
 * legacy object set stays `R3TR/PROG/<NAME>` so repeat checkouts rewrite it
 * byte-identically.
 */
async function withOrphanedProgPxReconciliation(
  ctx: ProcessGroupContext,
  result: GroupResult,
): Promise<GroupResult> {
  if (!isProgPxReconciliationCandidate(ctx, result)) {
    return result;
  }
  const identity = orphanedProgPxIdentity(ctx.group.identity);
  const descriptorPath = objectDescriptorPath(identity);
  const previous = await readDescriptor(
    ctx.root,
    descriptorPath,
    objectDescriptorSchema,
  );
  if (!previous || previous.state === 'deleted') return result;
  if (previous.identity.canonical !== identity.canonical) {
    throw new AdtFlowError(
      'working_tree_diverged',
      'An indexed descriptor identity does not match the expected object.',
      { object: identity.canonical },
    );
  }
  const ownedFiles = await assertReconcilableOwnership(ctx, identity, previous);
  const tombstone = createTombstoneDescriptor(
    identity,
    previous,
    ctx.configDigest,
    ctx.formatDigest,
  );
  const orphanPaths = [...ownedFiles.map((file) => file.path), descriptorPath];
  return {
    ...result,
    desired: [
      ...result.desired,
      {
        path: descriptorPath,
        content: stableJson(tombstone),
        role: 'metadata',
        owner: identity.canonical,
      },
    ],
    ownedPaths: [...result.ownedPaths, ...orphanPaths],
    ownedOwners: {
      ...result.ownedOwners,
      ...Object.fromEntries(
        orphanPaths.map((path) => [path, identity.canonical]),
      ),
    },
  };
}

function isOwnedComponentAbsence(ctx: ProcessGroupContext): boolean {
  const absentKind = ctx.mode === 'head' ? 'deleted' : 'added';
  const type = ctx.group.identity.type.toUpperCase();
  if (type === 'CLAS') {
    return ctx.group.entries.every(
      (entry) =>
        entry.component.id !== 'main' && entry.changeKind === absentKind,
    );
  }
  if (type === 'PROG/PX') {
    // LIMU/REPT evidence is component-scoped. A group containing only those
    // part deletions is not whole-object evidence and must not tombstone
    // unrelated text-pool parts.
    return ctx.group.entries.every(
      (entry) =>
        PROG_TEXT_POOL_COMPONENTS.has(entry.component.id) &&
        entry.changeKind === absentKind,
    );
  }
  if (type === 'PROG' && isLegacyAbapGitFormat(ctx.config)) {
    // In legacy abapgit mode a folded LIMU/REPT-only group (no main row)
    // is component-scoped evidence too: while the program's owned source
    // file exists, the missing text-pool parts must not tombstone it.
    return ctx.group.entries.every(
      (entry) =>
        PROG_TEXT_POOL_COMPONENTS.has(entry.component.id) &&
        entry.changeKind === absentKind,
    );
  }
  return false;
}

function hasPresentOwnedComponent(ctx: ProcessGroupContext): boolean {
  if (ctx.pending.previous?.state === 'present') return true;
  const type = ctx.group.identity.type.toUpperCase();
  if (type === 'PROG/PX') {
    // The PROG/PX absence branch reuses the indexed package location, so it
    // requires an indexed present descriptor. A merely matching tree file
    // carries no recorded ownership or package provenance: adopting it here
    // would write a present descriptor with an invented empty packagePath
    // for an object that was never materialized.
    return false;
  }
  return ctx.pending.ownedPaths.some((path) => {
    const parsed = ctx.dependencies.format.parseFilename?.(basename(path));
    return parsed?.extension === 'abap';
  });
}

async function buildComponentAbsenceResult(
  ctx: ProcessGroupContext,
): Promise<GroupResult> {
  if (ctx.group.identity.type.toUpperCase() === 'PROG/PX') {
    // Text-pool AFF materialization intentionally rejects an empty explicit
    // source map: no payload may be invented. Component-only absence instead
    // reuses the indexed package location and lets preservation retain exactly
    // the owned parts for which the transport carries no deletion evidence.
    // The indexed present descriptor is the only legitimate package
    // provenance here; without it this branch must never run.
    if (ctx.pending.previous?.state !== 'present') {
      throw new AdtFlowError(
        'internal_error',
        'PROG/PX component absence requires an indexed present descriptor.',
        { object: ctx.group.identity.canonical },
      );
    }
    return buildResultFromMaterializedFiles(
      ctx,
      {
        packagePath: ctx.pending.previous.packagePath,
        presentSelections: [],
        reusedIndexedSource: false,
      },
      [],
    );
  }

  const model = await ctx.limiters.metadata.run(() =>
    ctx.dependencies.loadObject(ctx.group.identity),
  );
  ctx.calls.metadata += model.metadataCalls ?? 1;
  return buildMaterializedResult(ctx, {
    model,
    sources: withAbsentTextPoolSources(ctx, {}),
    presentSelections: [],
    reusedIndexedSource: false,
  });
}

async function resolveEmptyGroup(
  ctx: ProcessGroupContext,
  identity: FlowObjectIdentity,
  descriptorPath: string,
  hasDeletions: boolean,
): Promise<GroupResult> {
  const { mode, pending } = ctx;
  if (mode === 'head' && hasDeletions) {
    return buildTombstoneResult(ctx, identity, descriptorPath);
  }
  if (mode === 'base' && pending.previous) {
    return handleBaseEmptyGroup(ctx, identity, descriptorPath);
  }
  if (
    mode === 'base' &&
    pending.ownedPaths.some((path) => !path.startsWith('.adt/'))
  ) {
    return { ...emptyGroupResult(), hasPresentObject: true };
  }
  return emptyGroupResult();
}

async function handleEmptyGroup(
  ctx: ProcessGroupContext,
  descriptorPath: string,
  hasDeletions: boolean,
): Promise<GroupResult> {
  const appComponentResult = await maybeSkipByAppComponent(ctx);
  if (appComponentResult) return appComponentResult;
  if (isOwnedComponentAbsence(ctx)) {
    if (hasPresentOwnedComponent(ctx)) {
      return buildComponentAbsenceResult(ctx);
    }
    if (ctx.group.identity.type.toUpperCase() === 'PROG/PX') {
      // Component-scoped absence is never whole-object evidence. Without an
      // indexed present descriptor there is no recorded ownership to
      // preserve and no package location to reuse, so the checkout neither
      // invents a present descriptor nor tombstones the object on partial
      // evidence. Matching pre-existing tree files stay untouched and
      // unowned; with nothing materialized or indexed the group is a no-op.
      return {
        ...emptyGroupResult(),
        hasPresentObject: ctx.pending.ownedPaths.some(
          (path) => !path.startsWith('.adt/'),
        ),
      };
    }
  }

  return resolveEmptyGroup(
    ctx,
    ctx.group.identity,
    descriptorPath,
    hasDeletions,
  );
}

function isDmeeSnapshotGroup(
  entries: readonly TransportSourceManifestEntry[],
): boolean {
  return (
    entries.length > 0 &&
    entries.every((entry) =>
      isDmeeObjectType((entry.repositoryObject ?? entry.object).type),
    )
  );
}

/**
 * Whether a classified DMEE load omission was recorded. Such omissions
 * mark the transport descriptor incomplete even outside partial mode, so
 * the next default checkout retries through the full path instead of
 * hitting the exact-head fast path and silently skipping the tree.
 */
function hasDmeeLoadOmission(
  skippedUnowned: FlowCheckoutResult['skipped'],
): boolean {
  return skippedUnowned.some(
    (item) =>
      item.object.startsWith('DMEE/') &&
      DMEE_LOAD_OMISSION_DIAGNOSTICS.has(item.diagnostic),
  );
}

function toDmeeSkipped(
  entry: TransportSourceManifestEntry,
  diagnostic: string,
): FlowSkippedObject {
  return {
    object: `${entry.object.type}/${entry.object.name}`,
    component: entry.component.id,
    diagnostic,
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
  };
}

async function processMetadataSnapshotGroup(
  ctx: ProcessGroupContext,
): Promise<GroupResult> {
  const { group, dependencies, limiters, calls } = ctx;
  let model: FlowObjectModel;
  try {
    model = await limiters.metadata.run(() =>
      dependencies.loadObject(group.identity),
    );
  } catch (error) {
    // DMEE head snapshots fail closed per diagnostic: when the OData
    // service is unavailable the tree is a bounded unsupported omission,
    // never an unhandled checkout crash (see dmeeLoadDiagnostic).
    const diagnostic = isDmeeSnapshotGroup(group.entries)
      ? dmeeLoadDiagnostic(error)
      : undefined;
    if (!diagnostic) throw error;
    return {
      ...emptyGroupResult(),
      skippedUnowned: group.entries.map((entry) =>
        toDmeeSkipped(entry, diagnostic),
      ),
    };
  }
  calls.metadata += model.metadataCalls ?? 1;

  if (isApplicationComponentExcluded(ctx.config, model)) {
    return {
      ...emptyGroupResult(),
      excludedByApplicationComponent: true,
    };
  }

  const result = await buildMaterializedResult(ctx, {
    model,
    sources: {},
    presentSelections: [],
    reusedIndexedSource: false,
  });
  // Snapshot caveats evidence successfully materialized content; a group that
  // resolved without a present object (for example a deterministic format
  // omission) must not carry them.
  if (!result.hasPresentObject) return result;
  return {
    ...result,
    caveats: uniqueByKey(group.entries.map(metadataSnapshotCaveat), (caveat) =>
      JSON.stringify([
        caveat.object,
        caveat.component,
        caveat.diagnostic,
        caveat.sourceTransport ?? '',
      ]),
    ),
  };
}

async function processGroup(ctx: ProcessGroupContext): Promise<GroupResult> {
  const { group, mode, dependencies, limiters, pending, calls } = ctx;
  const { identity } = group;
  const descriptorPath = objectDescriptorPath(identity);

  if (mode === 'head' && isMetadataSnapshotGroup(group.entries)) {
    return processMetadataSnapshotGroup(ctx);
  }

  const { presentSelections, exactIndexedSelection, hasDeletions } =
    buildGroupSelections(
      group,
      mode,
      pending.previous,
      ctx.configDigest,
      ctx.formatDigest,
    );

  if (presentSelections.length === 0) {
    return handleEmptyGroup(ctx, descriptorPath, hasDeletions);
  }

  // A foldable orphaned AFF text-pool family forces re-materialization: the
  // indexed reuse would replay the TPOOL-less legacy `.prog.xml` verbatim and
  // keep the island instead of folding it into the replacement.
  const orphanFold = await orphanTextPoolFold(ctx);
  const canReuseIndexed =
    exactIndexedSelection &&
    pending.previous !== undefined &&
    !hasPendingTextPoolCategoryRemoval(ctx) &&
    orphanFold === undefined;

  if (canReuseIndexed && !ctx.hasApplicationComponentFilter) {
    return reuseGroupIfExact(ctx, identity, descriptorPath);
  }

  const model = await limiters.metadata.run(() =>
    dependencies.loadObject(identity),
  );
  calls.metadata += model.metadataCalls ?? 1;

  if (isApplicationComponentExcluded(ctx.config, model)) {
    return {
      ...emptyGroupResult(),
      excludedByApplicationComponent: true,
    };
  }

  if (canReuseIndexed) {
    return reuseGroupIfExact(ctx, identity, descriptorPath);
  }

  const sourceReadEntries = presentSelections.map(({ entry }) => entry);
  let loadedSources: LoadedSources;
  try {
    loadedSources = await loadObjectSources(ctx, presentSelections);
  } catch (error) {
    // A failed immutable source read is a reportable omission for partial
    // checkouts, while non-partial callers keep the fail-closed contract.
    if (!ctx.partial || !isSourceRetrievalFailure(error)) throw error;
    const diagnostic = sourceOmissionDiagnostic(error);
    return {
      ...emptyGroupResult(),
      // Empty ownedPaths preserves a previously materialized object's
      // files: owned-but-not-desired paths are removal candidates, and the
      // present descriptor stays the authoritative file map for the next
      // checkout.
      skippedUnowned: sourceReadEntries.map((entry) =>
        toSourceReadSkipped(entry, diagnostic),
      ),
      sourceReadOmitted: true,
    };
  }

  return buildMaterializedResult(ctx, {
    model,
    sources: withAbsentTextPoolSources(ctx, {
      ...loadedSources.sources,
      ...(orphanFold ?? {}),
    }),
    presentSelections,
    reusedIndexedSource: loadedSources.reusedIndexedSource,
    injectedOrphanTextPool: orphanFold !== undefined,
  });
}

export interface AdtFlowService {
  reconcileDeletions(input: FlowDeletionInput): Promise<FlowDeletionResult>;
  checkout(
    input: FlowCheckoutInput,
    hooks?: FlowCheckoutHooks,
  ): Promise<FlowCheckoutResult>;
  index(input: FlowIndexInput): Promise<FlowCheckoutResult>;
}

/** Lifecycle hooks run while the workspace is exclusively checked out. */
export interface FlowCheckoutHooks {
  beforeCheckout?: () => Promise<void>;
  afterCheckout?: (result: FlowCheckoutResult) => Promise<void>;
}

const workspaceLocks = new Map<string, Promise<void>>();
const CHECKOUT_LOCK_PATH = '.adt/checkout.lock';
const CHECKOUT_LOCK_TIMEOUT_MS = 60_000;
const CHECKOUT_LOCK_STALE_MS = 10 * 60_000;
const CHECKOUT_LOCK_POLL_MS = 200;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function releaseCheckoutLock(lockPath: string): () => Promise<void> {
  return async () => {
    try {
      await unlink(lockPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  };
}

function throwCheckoutLockTimeout(root: string, lockPath: string): never {
  throw new AdtFlowError(
    'apply_failed',
    'Another checkout/index operation holds the workspace lock.',
    { root, lockPath },
  );
}

async function isExistingDirectory(path: string): Promise<boolean | undefined> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
}

async function writeCheckoutLockFile(lockPath: string): Promise<void> {
  const handle = await open(lockPath, 'wx');
  try {
    await handle.writeFile(
      JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }),
    );
  } catch (error) {
    await unlink(lockPath).catch(() => undefined);
    throw error;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

async function tryAcquireCheckoutLock(
  lockPath: string,
): Promise<(() => Promise<void>) | 'exists' | 'skip'> {
  try {
    await mkdir(dirname(lockPath), { recursive: true });
    await writeCheckoutLockFile(lockPath);
    return releaseCheckoutLock(lockPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return 'exists';
    if (code === 'ENOENT' || code === 'ENOTDIR') return 'skip';
    throw error;
  }
}

async function tryReclaimStaleLock(lockPath: string): Promise<boolean> {
  try {
    const info = await stat(lockPath);
    const ageMs = Date.now() - (info.birthtimeMs || info.mtimeMs);
    if (ageMs <= CHECKOUT_LOCK_STALE_MS) return false;
  } catch {
    return true;
  }
  await unlink(lockPath).catch(() => undefined);
  return true;
}

async function acquireCheckoutFileLock(
  root: string,
): Promise<() => Promise<void>> {
  const absoluteRoot = resolve(root);
  const lockPath = resolve(absoluteRoot, CHECKOUT_LOCK_PATH);
  const deadline = Date.now() + CHECKOUT_LOCK_TIMEOUT_MS;

  if ((await isExistingDirectory(absoluteRoot)) !== true) {
    return () => Promise.resolve();
  }

  while (Date.now() < deadline) {
    const acquired = await tryAcquireCheckoutLock(lockPath);
    if (acquired === 'skip') return () => Promise.resolve();
    if (acquired !== 'exists') return acquired;

    if (await tryReclaimStaleLock(lockPath)) continue;
    await sleep(CHECKOUT_LOCK_POLL_MS);
  }

  return throwCheckoutLockTimeout(absoluteRoot, lockPath);
}

async function withWorkspaceLock<T>(
  root: string,
  operation: () => Promise<T>,
): Promise<T> {
  let key = resolve(root);
  try {
    key = await realpath(root);
  } catch {
    // Checkout will report its normal root/path error when the directory is absent.
  }

  const previous = workspaceLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolveCurrent) => {
    release = resolveCurrent;
  });
  const queued = previous.then(() => current);
  workspaceLocks.set(key, queued);
  await previous;
  let releaseFileLock: (() => Promise<void>) | undefined;
  try {
    releaseFileLock = await acquireCheckoutFileLock(key);
    return await operation();
  } finally {
    try {
      await releaseFileLock?.();
    } catch {
      // Do not mask the original operation error.
    } finally {
      release();
      if (workspaceLocks.get(key) === queued) workspaceLocks.delete(key);
    }
  }
}

interface FlowContext {
  root: string;
  mode: 'base' | 'head';
  partial: boolean;
  requested: string[];
  /** Normalized where-used package prefixes; empty means impact is disabled. */
  noteImpactPackages: string[];
  config: FlowConfig;
  configDigest: string;
  formatDigest: string;
  dependencies: FlowCheckoutDependencies;
  calls: { manifest: number; metadata: number; source: number };
}

interface CheckoutContext extends FlowContext {
  materialize: NonNullable<FormatPlugin['materialize']>;
}

function createFlowContext(
  input: Pick<
    FlowCheckoutInput,
    'root' | 'transports' | 'mode' | 'partial' | 'config' | 'noteImpactPackages'
  >,
  dependencies: FlowCheckoutDependencies,
): FlowContext {
  const parsed = flowConfigSchema.safeParse(input.config);
  if (!parsed.success) {
    throw new AdtFlowError(
      'configuration_invalid',
      'adt.config.ts contains an invalid flow section.',
    );
  }
  const config = parsed.data;
  if (config.format.id !== dependencies.format.id) {
    throw new AdtFlowError(
      'format_unsupported',
      'The selected format is not registered for flow.',
    );
  }
  return {
    root: input.root,
    mode: input.mode ?? 'head',
    partial: input.partial === true,
    requested: normalizeTransports(input.transports),
    noteImpactPackages: normalizeNoteImpactPackages(
      input.noteImpactPackages ?? [],
    ),
    config,
    configDigest: digest(config),
    formatDigest: digest({
      id: dependencies.format.id,
      options: config.format.options ?? {},
      supportedTypes: [...dependencies.format.supportedTypes].sort((a, b) =>
        compareStrings(a, b),
      ),
    }),
    dependencies,
    calls: { manifest: 0, metadata: 0, source: 0 },
  };
}

function createCheckoutContext(
  input: FlowCheckoutInput,
  dependencies: FlowCheckoutDependencies,
): CheckoutContext {
  const context = createFlowContext(input, dependencies);
  const materialize = dependencies.format.materialize?.bind(
    dependencies.format,
  );
  if (!materialize) {
    throw new AdtFlowError(
      'format_unsupported',
      'The selected format does not support flow materialization.',
    );
  }
  return { ...context, materialize };
}

async function tryExactHeadFastPath(
  ctx: CheckoutContext,
): Promise<FlowCheckoutResult | undefined> {
  if (ctx.mode !== 'head') return undefined;
  // Partial checkouts must rebuild the manifest to know which objects
  // were skipped; the fast path returns an empty skipped list and would
  // omit gaps from the partial report.
  if (ctx.partial) return undefined;
  const fast = await exactHeadFastPath(
    ctx.root,
    ctx.requested,
    ctx.configDigest,
    ctx.formatDigest,
    ctx.dependencies.format,
  );
  if (!fast) return undefined;
  // The exact-head fast path must not hide an orphaned AFF PROG/PX
  // descriptor this checkout supersedes: the full checkout reconciles it.
  if (isLegacyAbapGitFormat(ctx.config)) {
    if (await hasOrphanedProgPxDescriptor(ctx.root, fast.descriptorPaths)) {
      return undefined;
    }
    if (
      await hasFoldableTextPoolOrphan(
        ctx.root,
        fast.ownedPaths,
        ctx.dependencies.format,
      )
    ) {
      return undefined;
    }
  }
  return {
    mode: ctx.mode,
    requestedTransports: ctx.requested,
    scopeTransports: fast.scopeTransports,
    changed: [],
    moved: [],
    removed: [],
    unchanged: fast.ownedPaths,
    descriptors: fast.descriptorPaths,
    skipped: [],
    sapCalls: ctx.calls,
    fastPath: 'exact-head',
  };
}

interface ManifestContext {
  manifest: TransportSourceManifest;
  entries: TransportSourceManifestEntry[];
  skipped: FlowCheckoutResult['skipped'];
  derived: FlowCheckoutResult['skipped'];
  metadataLimiter: Limiter;
  sourceLimiter: Limiter;
  maxSourceBytes: number;
  hasApplicationComponentFilter: boolean;
  groups: ReturnType<typeof groupEntries>;
  srcFilesByObject: Map<string, string[]>;
}

function buildManifestRequestOptions(
  config: FlowContext['config'],
): BuildManifestOptions {
  const options: BuildManifestOptions = {
    concurrency: config.concurrency?.metadata ?? DEFAULT_METADATA_CONCURRENCY,
  };
  if (config.include?.objectTypes?.length) {
    options.objectTypes = config.include.objectTypes.map((type) =>
      type.toUpperCase(),
    );
  }
  return options;
}

function prepareGroups(
  entries: TransportSourceManifestEntry[],
  mode: 'base' | 'head',
  config: FlowConfig,
): ReturnType<typeof groupEntries> {
  const groups = groupEntries(entries, config);
  for (const group of groups) {
    if (mode === 'head' && isMetadataSnapshotGroup(group.entries)) continue;
    for (const entry of group.entries) selectedVersion(entry, mode);
  }
  return groups;
}

/**
 * Resolve the group canonical one absence row belongs to. Prefer the
 * repository owner when the manifest reports one (`repositoryObject`, the
 * method-level LIMU shape); otherwise resolve through the raw CTS row a
 * group entry carries. Returns undefined when no group owns the row.
 */
function absentRowGroupCanonical(
  absent: TransportSourceManifestAbsentComponent,
  config: FlowConfig,
  groupCanicals: ReadonlySet<string>,
  groupByRawRow: ReadonlyMap<string, string>,
): string | undefined {
  const owner = absent.repositoryObject ?? absent.object;
  const ownerCanonical = foldLegacyAbapGitIdentity(owner, config).canonical;
  if (groupCanicals.has(ownerCanonical)) return ownerCanonical;
  return groupByRawRow.get(ownerCanonical);
}

/** Raw CTS row -> owning group: method-level rows group under their
 * repository owner, so the raw row alone never matches a group identity. */
function rawRowGroupIndex(
  groups: ReturnType<typeof groupEntries>,
  config: FlowConfig,
): Map<string, string> {
  const index = new Map<string, string>();
  for (const group of groups) {
    for (const entry of group.entries) {
      index.set(
        foldLegacyAbapGitIdentity(entry.object, config).canonical,
        group.identity.canonical,
      );
    }
  }
  return index;
}

/** Group the absence rows by the canonical identity that owns them. */
function absenceByGroup(
  absentComponents: readonly TransportSourceManifestAbsentComponent[],
  config: FlowConfig,
  groupCanicals: ReadonlySet<string>,
  groupByRawRow: ReadonlyMap<string, string>,
): Map<string, Set<string>> {
  const byObject = new Map<string, Set<string>>();
  for (const absent of absentComponents) {
    const canonical = absentRowGroupCanonical(
      absent,
      config,
      groupCanicals,
      groupByRawRow,
    );
    if (canonical === undefined) continue;
    const components = byObject.get(canonical) ?? new Set<string>();
    components.add(absent.component.id);
    byObject.set(canonical, components);
  }
  return byObject;
}

/**
 * Attach proven component-absence evidence to the group that owns it. The
 * manifest reports absence per CTS row; groups key on the folded canonical
 * identity of the repository owner. A class can arrive as a method-level
 * LIMU row: its absence evidence names the raw row on `object` and the
 * R3TR CLAS owner on `repositoryObject` (mirroring entries), so resolve the
 * owner first; rows without a repository owner resolve through the raw CTS
 * row a group entry carries.
 */
function attachProvenAbsentComponents(
  groups: ReturnType<typeof groupEntries>,
  absentComponents:
    readonly TransportSourceManifestAbsentComponent[] | undefined,
  config: FlowConfig,
): void {
  if (!absentComponents?.length) return;
  const groupCanicals = new Set(
    groups.map((group) => group.identity.canonical),
  );
  const groupByRawRow = rawRowGroupIndex(groups, config);
  const byObject = absenceByGroup(
    absentComponents,
    config,
    groupCanicals,
    groupByRawRow,
  );
  for (const group of groups) {
    const components = byObject.get(group.identity.canonical);
    if (components) group.absentComponents = components;
  }
}

function inexactEntries(
  entries: readonly TransportSourceManifestEntry[],
  partial: boolean,
  mode: 'base' | 'head',
  materializeMetadataSnapshots: boolean,
): TransportSourceManifestEntry[] {
  const inexact = entries.filter(
    (entry) =>
      !entry.exact &&
      !isUnsupportedEntry(entry) &&
      !(isDerivedEntry(entry) && !isTextPoolEntry(entry)) &&
      !(
        materializeMetadataSnapshots &&
        mode === 'head' &&
        isMetadataSnapshotEntry(entry)
      ),
  );
  if (inexact.length > 0 && !partial) {
    // Preserve the original all-or-nothing safety contract for every caller
    // which has not explicitly elected to publish an incomplete boundary.
    selectedVersion(inexact[0]!, 'head');
  }
  return inexact;
}

function toSkipped(entry: TransportSourceManifestEntry): FlowSkippedObject {
  return {
    object: `${entry.object.type}/${entry.object.name}`,
    component: entry.component.id,
    diagnostic: omissionDiagnostic(entry),
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
  };
}

/** Diagnostic codes whose manifest resolution already proves that filtering
 * must not re-attempt an owner metadata load. */
const PRE_RESOLVED_METADATA_SKIP_CODES = new Set<string>([
  'OBJECT_METADATA_HTTP_ERROR',
  'OBJECT_METADATA_LOAD_FAILED',
  'OBJECT_METADATA_NOT_FOUND',
  'OBJECT_METADATA_TRANSPORT_ERROR',
  'DOCU_SUBOBJECT_UNSUPPORTED',
  // DMC migration cockpit rows and LIMU/WAPP BSP subobjects have no owner
  // model at all: the manifest already proves there is nothing to load for
  // application-component filtering.
  'DMC_MIGRATION_OBJECT_UNSUPPORTED',
  'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
  // BSP applications, SAP Gateway artifacts, MIME repository objects, OTR
  // texts, TOBJ maintenance objects and DMEE format trees are pre-resolved
  // unsupported boundaries: the manifest already proves there is nothing to
  // load for application-component filtering.
  'BSP_OBJECT_UNSUPPORTED',
  'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
  'MIME_OBJECT_UNSUPPORTED',
  'OTR_TEXT_OBJECT_UNSUPPORTED',
  'TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED',
  'DMEE_FORMAT_TREE_UNSUPPORTED',
  // Bounded unsupported object boundaries (view maintenance, SAPscript
  // texts, authorization groups, workflow objects, transactions,
  // authorization defaults, ENHO subtypes): the manifest already proves
  // there is nothing to load for application-component filtering.
  'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED',
  'SAPSCRIPT_TEXT_OBJECT_UNSUPPORTED',
  'AUTH_GROUP_OBJECT_UNSUPPORTED',
  'WORKFLOW_OBJECT_UNSUPPORTED',
  'TRANSACTION_OBJECT_UNSUPPORTED',
  'AUTH_DEFAULT_OBJECT_UNSUPPORTED',
  'ENHO_SUBTYPE_UNSUPPORTED',
  // SNOTE rows have no repository metadata at all: the manifest already
  // proves there is no owner model to load for application-component
  // filtering.
  'SNOTE_CORRECTION_INSTRUCTION',
  'SNOTE_SAP_NOTE',
]);

export async function filterSkippedByApplicationComponent(
  entries: readonly TransportSourceManifestEntry[],
  ctx: FlowContext,
  limiter: Limiter,
  toSkipped: (entry: TransportSourceManifestEntry) => FlowSkippedObject,
): Promise<FlowCheckoutResult['skipped']> {
  const byIdentity = groupByCanonicalIdentity(entries, ctx.config);

  const skipped: FlowCheckoutResult['skipped'] = [];
  const pushSkipped = (identityEntries: TransportSourceManifestEntry[]) => {
    for (const entry of identityEntries) {
      skipped.push(toSkipped(entry));
    }
  };

  await Promise.all(
    [...byIdentity.values()].map(
      async ({ identity, entries: identityEntries }) => {
        if (
          identityEntries.some((entry) =>
            PRE_RESOLVED_METADATA_SKIP_CODES.has(
              entry.diagnostic?.code as string,
            ),
          )
        ) {
          pushSkipped(identityEntries);
          return;
        }

        try {
          const model = await limiter.run(() =>
            ctx.dependencies.loadObject(identity),
          );
          ctx.calls.metadata += model.metadataCalls ?? 1;
          if (isApplicationComponentExcluded(ctx.config, model)) return;
          pushSkipped(identityEntries);
        } catch (error) {
          if (error instanceof AdtFlowError) {
            pushSkipped(identityEntries);
            return;
          }
          throw error;
        }
      },
    ),
  );
  return skipped;
}

async function skippedInexactEntries(
  entries: readonly TransportSourceManifestEntry[],
  ctx: FlowContext,
  limiter: Limiter,
  hasApplicationComponentFilter: boolean,
): Promise<FlowCheckoutResult['skipped']> {
  if (!hasApplicationComponentFilter) {
    return entries.map(toSkipped);
  }
  return filterSkippedByApplicationComponent(entries, ctx, limiter, toSkipped);
}

async function unsupportedEntries(
  entries: readonly TransportSourceManifestEntry[],
  ctx: FlowContext,
  limiter: Limiter,
  hasApplicationComponentFilter: boolean,
): Promise<FlowCheckoutResult['skipped']> {
  const unsupported = entries.filter(isUnsupportedEntry);
  if (!hasApplicationComponentFilter) {
    return unsupported.map(toSkipped);
  }
  return filterSkippedByApplicationComponent(
    unsupported,
    ctx,
    limiter,
    toSkipped,
  );
}

interface ScopedEntryClassification {
  skipped: FlowCheckoutResult['skipped'];
  inexact: TransportSourceManifestEntry[];
  materializable: TransportSourceManifestEntry[];
}

async function classifyScopedEntries(
  scopedEntries: readonly TransportSourceManifestEntry[],
  ctx: FlowContext,
  metadataLimiter: Limiter,
  hasApplicationComponentFilter: boolean,
  materializeMetadataSnapshots: boolean,
): Promise<ScopedEntryClassification> {
  const skipped = await unsupportedEntries(
    scopedEntries,
    ctx,
    metadataLimiter,
    hasApplicationComponentFilter,
  );
  const inexact = inexactEntries(
    scopedEntries,
    ctx.partial,
    ctx.mode,
    materializeMetadataSnapshots,
  );
  skipped.push(
    ...(await skippedInexactEntries(
      inexact,
      ctx,
      metadataLimiter,
      hasApplicationComponentFilter,
    )),
  );
  const inexactSet = new Set(inexact);
  return {
    skipped,
    inexact,
    materializable: scopedEntries.filter(
      (entry) => !isUnsupportedEntry(entry) && !inexactSet.has(entry),
    ),
  };
}

function unavailableMainComponentIndex(
  scopedEntries: readonly TransportSourceManifestEntry[],
  inexact: readonly TransportSourceManifestEntry[],
  config: FlowConfig,
): Map<string, TransportSourceManifestEntry> {
  const inexactSet = new Set(inexact);
  const unavailable = new Map<string, TransportSourceManifestEntry>();
  for (const entry of scopedEntries) {
    if (entry.component.id !== 'main') continue;
    if (!isUnsupportedEntry(entry) && !inexactSet.has(entry)) continue;
    unavailable.set(
      foldLegacyAbapGitIdentity(materializedObject(entry), config).canonical,
      entry,
    );
  }
  return unavailable;
}

function companionSkip(
  entry: TransportSourceManifestEntry,
  unavailableMain: TransportSourceManifestEntry,
): FlowSkippedObject {
  return {
    object: `${entry.object.type}/${entry.object.name}`,
    component: entry.component.id,
    diagnostic:
      unavailableMain.diagnostic?.code ?? omissionDiagnostic(unavailableMain),
    ...(entry.sourceTransport
      ? { sourceTransport: entry.sourceTransport }
      : {}),
  };
}

function assertNotDerivedTextPool(entry: TransportSourceManifestEntry): void {
  if (!isDerivedEntry(entry) || !isTextPoolEntry(entry)) return;
  const textPoolType = materializedObject(entry).type.trim().toUpperCase();
  throw new AdtFlowError(
    'manifest_inexact',
    `${textPoolType} text-pool boundaries must be exact per part; derived boundaries are impossible by construction.`,
    {
      object: `${entry.object.type}/${entry.object.name}`,
      component: entry.component.id,
      diagnostic: entry.diagnostic?.code,
    },
  );
}

/**
 * Apply object-level companion and provenance guards without dropping rows.
 * Class companion fragments are reported when main is unavailable; derived
 * non-text-pool components are materialized with an explicit caveat; a derived
 * PROG/PX/CLAS/PX row violates the manifest invariant and fails closed.
 */
function guardMaterializableEntries(
  entries: readonly TransportSourceManifestEntry[],
  unavailableMainComponents: ReadonlyMap<string, TransportSourceManifestEntry>,
  skipped: FlowCheckoutResult['skipped'],
  config: FlowConfig,
): {
  entries: TransportSourceManifestEntry[];
  derived: FlowCheckoutResult['skipped'];
} {
  const derived: FlowCheckoutResult['skipped'] = [];
  const guarded: TransportSourceManifestEntry[] = [];
  for (const entry of entries) {
    const canonical = foldLegacyAbapGitIdentity(
      materializedObject(entry),
      config,
    ).canonical;
    const unavailableMain = unavailableMainComponents.get(canonical);
    if (unavailableMain) {
      skipped.push(companionSkip(entry, unavailableMain));
      continue;
    }

    assertNotDerivedTextPool(entry);
    if (isDerivedEntry(entry)) derived.push(toSkipped(entry));
    guarded.push(entry);
  }
  return { entries: guarded, derived };
}

async function buildManifestAndGroups(
  ctx: FlowContext,
  materializeMetadataSnapshots = true,
): Promise<ManifestContext> {
  ctx.calls.manifest += 1;
  const manifest = await ctx.dependencies.buildManifest(
    ctx.requested,
    buildManifestRequestOptions(ctx.config),
  );
  // A subtype contradiction is stronger than an incomplete boundary or a
  // package-scope filter. Conflict evidence is produced before package
  // metadata is known, so filtering first could silently discard the only
  // row that proves the input is contradictory. Even partial/index callers
  // must not turn it into an omission that downstream consumers could
  // mistake for a merely unsupported or unavailable object.
  assertNoSubtypeConflictDiagnostics(manifest.entries);
  const scopedEntries = manifest.entries.filter((entry) =>
    packageMatches(entry.object.packageName, ctx.config.include?.packages),
  );
  const metadataLimiter = new Limiter(
    ctx.config.concurrency?.metadata ?? DEFAULT_METADATA_CONCURRENCY,
  );
  const hasApplicationComponentFilter =
    (ctx.config.include?.applicationComponents?.length ?? 0) > 0;
  const classification = await classifyScopedEntries(
    scopedEntries,
    ctx,
    metadataLimiter,
    hasApplicationComponentFilter,
    materializeMetadataSnapshots,
  );

  const unavailableMainComponents = unavailableMainComponentIndex(
    scopedEntries,
    classification.inexact,
    ctx.config,
  );
  const guarded = guardMaterializableEntries(
    classification.materializable,
    unavailableMainComponents,
    classification.skipped,
    ctx.config,
  );
  const sourceLimiter = new Limiter(
    ctx.config.concurrency?.sources ?? DEFAULT_SOURCE_CONCURRENCY,
  );
  const maxSourceBytes = ctx.config.maxSourceBytes ?? DEFAULT_MAX_SOURCE_BYTES;

  const allSrcFiles = await walkFiles(ctx.root, 'src');
  const srcFilesByObject = buildObjectFileIndex(
    allSrcFiles,
    ctx.dependencies.format,
  );
  const groups = prepareGroups(guarded.entries, ctx.mode, ctx.config);
  attachProvenAbsentComponents(groups, manifest.absentComponents, ctx.config);

  return {
    manifest,
    entries: guarded.entries,
    skipped: classification.skipped,
    derived: guarded.derived,
    metadataLimiter,
    sourceLimiter,
    maxSourceBytes,
    hasApplicationComponentFilter,
    groups,
    srcFilesByObject,
  };
}

interface PendingObjectOwnership {
  previous?: ObjectDescriptor;
  ownedPaths: string[];
  /** Matching src files that recorded ownership never covered. */
  unownedMatching: string[];
}

type PendingOwnership = Map<string, PendingObjectOwnership>;

async function validateIndexedOwnership(
  ctx: FlowContext,
  identity: FlowObjectIdentity,
  descriptor: ObjectDescriptor,
): Promise<void> {
  descriptor.ownedFiles = filterOwnedFiles(
    descriptor.ownedFiles,
    identity,
    ctx.dependencies.format,
  );
  const path = await findDivergedOwnedPath(ctx.root, descriptor.ownedFiles);
  if (path !== undefined) {
    throw new AdtFlowError(
      'working_tree_diverged',
      'An indexed file differs from its recorded content hash.',
      { object: identity.canonical, path },
    );
  }
}

async function buildPendingOwnership(
  ctx: CheckoutContext,
  groups: ManifestContext['groups'],
  srcFilesByObject: Map<string, string[]>,
): Promise<PendingOwnership> {
  const pendingOwnership: PendingOwnership = new Map();
  await Promise.all(
    groups.map(async ({ identity }) => {
      const descriptorPath = objectDescriptorPath(identity);
      const previous = await readDescriptor(
        ctx.root,
        descriptorPath,
        objectDescriptorSchema,
      );
      if (previous && previous.identity.canonical !== identity.canonical) {
        throw new AdtFlowError(
          'working_tree_diverged',
          'An indexed descriptor identity does not match the expected object.',
          { object: identity.canonical },
        );
      }
      const owned: string[] = [];
      const unownedMatching: string[] = [];
      if (previous && previous.state === 'present') {
        // A previously materialized object remains the authoritative file map.
        await validateIndexedOwnership(ctx, identity, previous);
        for (const file of previous.ownedFiles) owned.push(file.path);
        owned.push(descriptorPath);
      } else if (previous) {
        // Omitted and deleted descriptors own no source files. Pre-existing
        // matching files are never adopted without recorded ownership:
        // planRepositoryChanges rejects the desired path with
        // path_collision, preserving the unowned bytes, and a deletion
        // retry cannot remove files no descriptor ever recorded. Only the
        // descriptor file itself is claimed, so a retry can rewrite that
        // SDK-owned metadata without an unowned-collision rejection.
        owned.push(descriptorPath);
        unownedMatching.push(
          ...filterOwnedPaths(
            srcFilesByObject.get(formatFileOwnershipKey(identity)) ?? [],
            identity,
            ctx.dependencies.format,
          ),
        );
      } else {
        // No descriptor at all: fresh-object semantics adopt matching
        // pre-existing files, exactly like the historical behavior.
        const key = formatFileOwnershipKey(identity);
        const files = filterOwnedPaths(
          srcFilesByObject.get(key) ?? [],
          identity,
          ctx.dependencies.format,
        );
        for (const path of files) owned.push(path);
        owned.push(descriptorPath);
      }
      pendingOwnership.set(identity.canonical, {
        previous,
        ownedPaths: owned,
        unownedMatching,
      });
    }),
  );
  return pendingOwnership;
}

interface CheckoutAccumulator {
  desired: DesiredFile[];
  descriptorPaths: string[];
  ownedPaths: Set<string>;
  ownedOwners: Map<string, string>;
}

type ProcessedGroups = CheckoutAccumulator & {
  reusedIndexedComponent: boolean;
  absentObjects: string[];
  skippedUnowned: FlowSkippedObject[];
  caveats: FlowSkippedObject[];
};

/** Assemble the per-group processing context shared by processGroup and reconciliation. */
function buildGroupContext(
  ctx: CheckoutContext,
  manifestContext: ManifestContext,
  group: ManifestContext['groups'][number],
  pending: PendingObjectOwnership,
): ProcessGroupContext {
  return {
    root: ctx.root,
    group,
    mode: ctx.mode,
    partial: ctx.partial,
    config: ctx.config,
    configDigest: ctx.configDigest,
    formatDigest: ctx.formatDigest,
    dependencies: ctx.dependencies,
    limiters: {
      metadata: manifestContext.metadataLimiter,
      source: manifestContext.sourceLimiter,
    },
    maxSourceBytes: manifestContext.maxSourceBytes,
    materialize: ctx.materialize,
    pending,
    hasApplicationComponentFilter:
      manifestContext.hasApplicationComponentFilter,
    calls: ctx.calls,
  };
}

/** Mutable cross-group accumulation state shared by parallel group processing. */
interface GroupAccumulator {
  desired: DesiredFile[];
  descriptorPaths: string[];
  ownedPaths: Set<string>;
  ownedOwners: Map<string, string>;
  absentObjects: Set<string>;
  skippedUnowned: FlowSkippedObject[];
  caveats: FlowSkippedObject[];
  reusedIndexedComponent: boolean;
}

function accumulateGroupResult(
  accum: GroupAccumulator,
  group: ManifestContext['groups'][number],
  result: GroupResult,
): void {
  for (const file of result.desired) accum.desired.push(file);
  for (const path of result.descriptorPaths) accum.descriptorPaths.push(path);
  for (const path of result.ownedPaths) {
    accum.ownedPaths.add(path);
    accum.ownedOwners.set(
      path,
      result.ownedOwners?.[path] ?? group.identity.canonical,
    );
  }
  if (result.skippedUnowned) {
    accum.skippedUnowned.push(...result.skippedUnowned);
  }
  if (result.caveats) accum.caveats.push(...result.caveats);
  if (result.reusedIndexedComponent) accum.reusedIndexedComponent = true;
}

/**
 * A base boundary reports an object as absent when the transport only adds
 * it and nothing materialized or carried it over from the index.
 */
function isBaseAbsentCandidate(
  ctx: CheckoutContext,
  group: ManifestContext['groups'][number],
  result: GroupResult,
): boolean {
  return (
    ctx.mode === 'base' &&
    group.entries.every(
      (entry) => entry.exact && entry.changeKind === 'added',
    ) &&
    result.excludedByApplicationComponent !== true &&
    result.hasPresentObject !== true &&
    result.formatUnsupported !== true &&
    result.sourceReadOmitted !== true
  );
}

/** Process one group and merge its result into the shared accumulator. */
async function accumulateGroup(
  ctx: CheckoutContext,
  manifestContext: ManifestContext,
  pendingOwnership: PendingOwnership,
  group: ManifestContext['groups'][number],
  accum: GroupAccumulator,
): Promise<void> {
  const pending = pendingOwnership.get(group.identity.canonical);
  if (!pending) {
    throw new AdtFlowError(
      'configuration_invalid',
      'Object ownership state is missing for a group.',
      { object: group.identity.canonical },
    );
  }
  const groupContext = buildGroupContext(ctx, manifestContext, group, pending);
  const processed = await processGroup(groupContext);
  const reconciled = await withOrphanedProgPxReconciliation(
    groupContext,
    processed,
  );
  accumulateGroupResult(accum, group, reconciled);
  if (isBaseAbsentCandidate(ctx, group, reconciled)) {
    accum.absentObjects.add(group.identity.canonical);
  }
}

async function processAllGroups(
  ctx: CheckoutContext,
  manifestContext: ManifestContext,
  pendingOwnership: PendingOwnership,
): Promise<ProcessedGroups> {
  const accum: GroupAccumulator = {
    desired: [],
    descriptorPaths: [],
    ownedPaths: new Set(),
    ownedOwners: new Map(),
    absentObjects: new Set(),
    skippedUnowned: [],
    caveats: [],
    reusedIndexedComponent: false,
  };
  await Promise.all(
    manifestContext.groups.map(async (group) =>
      accumulateGroup(ctx, manifestContext, pendingOwnership, group, accum),
    ),
  );
  return {
    desired: accum.desired,
    descriptorPaths: accum.descriptorPaths,
    ownedPaths: accum.ownedPaths,
    ownedOwners: accum.ownedOwners,
    reusedIndexedComponent: accum.reusedIndexedComponent,
    absentObjects: [...accum.absentObjects].sort(compareStrings),
    skippedUnowned: accum.skippedUnowned,
    caveats: accum.caveats,
  };
}

function componentDeletionKey(record: ComponentDeletion): string {
  return JSON.stringify([
    record.pgmid,
    record.type,
    record.name,
    record.component,
    record.sourceTransport,
  ]);
}

/**
 * Normalize exact deletion entries without widening them to object state.
 * CTS inventory proves object rows, while these rows preserve the precise
 * source component whose head boundary is absent.
 */
function exactComponentDeletions(
  manifest: TransportSourceManifest,
  transport: string,
): ComponentDeletion[] {
  const records = new Map<string, ComponentDeletion>();
  for (const entry of manifest.entries) {
    if (
      entry.sourceTransport !== transport ||
      entry.changeKind !== 'deleted' ||
      !entry.exact
    ) {
      continue;
    }
    const identity = objectIdentity(materializedObject(entry));
    const record: ComponentDeletion = {
      pgmid: identity.pgmid,
      type: identity.type,
      name: identity.name,
      component: entry.component.id,
      sourceTransport: entry.sourceTransport,
    };
    const key = componentDeletionKey(record);
    if (!records.has(key)) records.set(key, record);
  }
  return [...records.values()].sort((left, right) =>
    compareStrings(componentDeletionKey(left), componentDeletionKey(right)),
  );
}

async function addTransportDescriptors(
  ctx: FlowContext,
  manifest: TransportSourceManifest,
  accum: CheckoutAccumulator,
  incomplete: boolean,
): Promise<void> {
  const { descriptorPaths, desired, ownedPaths, ownedOwners } = accum;
  const relevantObjectDescriptors = [...new Set(descriptorPaths)].sort(
    compareStrings,
  );
  const existingByTransport = new Map<string, TransportDescriptor | undefined>(
    await Promise.all(
      manifest.scopeTransports.map(async (transport) => {
        try {
          return [
            transport,
            await readDescriptor(
              ctx.root,
              transportDescriptorPath(transport),
              transportDescriptorSchema,
            ),
          ] as const;
        } catch {
          return [transport, undefined] as const;
        }
      }),
    ),
  );
  for (const transport of manifest.scopeTransports) {
    const path = transportDescriptorPath(transport);
    const existing = existingByTransport.get(transport);
    const matchesCurrentCheckout =
      existing !== undefined &&
      stableJson(existing.requestedTransports) === stableJson(ctx.requested) &&
      stableJson(existing.scopeTransports) ===
        stableJson(manifest.scopeTransports);
    const isPreviousSelfDescriptor =
      existing?.requestedTransports.includes(transport) === true &&
      existing.scopeTransports.includes(transport);
    if (
      existing?.scopeTransports.includes(transport) &&
      (matchesCurrentCheckout || isPreviousSelfDescriptor)
    ) {
      ownedPaths.add(path);
      ownedOwners.set(path, 'flow-index');
    }
    if (ctx.mode === 'head') {
      const componentDeletions = exactComponentDeletions(manifest, transport);
      const descriptor: TransportDescriptor = {
        schemaVersion: 1,
        requestedTransports: ctx.requested,
        scopeTransports: manifest.scopeTransports,
        inventory: (manifest.inventory ?? []).filter(
          (object) => object.sourceTransport === transport,
        ),
        componentDeletions,
        subtypeConflictAudit: true,
        objects: relevantObjectDescriptors,
        configDigest: ctx.configDigest,
        formatDigest: ctx.formatDigest,
        ...(incomplete ? { incomplete: true } : {}),
      };
      desired.push({
        path,
        content: stableJson(descriptor),
        role: 'metadata',
        owner: 'flow-index',
      });
      descriptorPaths.push(path);
    }
  }
}

/** Whether a skipped entry's diagnostic durably matches this manifest
 * entry — including classified DMEE load omissions, which carry their own
 * diagnostics instead of the manifest omission code. */
function skippedDiagnosticAccepted(
  entry: TransportSourceManifestEntry,
  diagnostic: string,
): boolean {
  return (
    diagnostic === omissionDiagnostic(entry) ||
    formatOmissionDiagnostic(diagnostic) !== undefined ||
    SOURCE_READ_OMISSION_DIAGNOSTICS.has(diagnostic) ||
    (isDmeeObjectType(entry.object.type) &&
      DMEE_LOAD_OMISSION_DIAGNOSTICS.has(diagnostic))
  );
}

function matchedSkippedEntry(
  entry: TransportSourceManifestEntry,
  skipped: FlowCheckoutResult['skipped'],
): FlowSkippedObject | undefined {
  return skipped.find(
    (item) =>
      item.object === `${entry.object.type}/${entry.object.name}` &&
      item.component === entry.component.id &&
      item.sourceTransport === entry.sourceTransport &&
      skippedDiagnosticAccepted(entry, item.diagnostic),
  );
}

function skippedEntryMatches(
  entry: TransportSourceManifestEntry,
  skipped: FlowCheckoutResult['skipped'],
): boolean {
  return matchedSkippedEntry(entry, skipped) !== undefined;
}

/**
 * Persist identities for objects deliberately omitted by a partial checkout.
 * They own no source paths, but remain discoverable from the transport index
 * with the exact reason that prevented materialization.
 */
async function addOmittedObjectDescriptors(
  ctx: FlowContext,
  manifest: TransportSourceManifest,
  skipped: FlowCheckoutResult['skipped'],
  accum: CheckoutAccumulator,
): Promise<void> {
  if (ctx.mode !== 'head' || !ctx.partial) return;

  const omittedGroups = groupEntries(
    manifest.entries.filter((entry) => skippedEntryMatches(entry, skipped)),
    ctx.config,
  );
  for (const { identity, entries } of omittedGroups) {
    const descriptorPath = objectDescriptorPath(identity);
    if (accum.descriptorPaths.includes(descriptorPath)) continue;

    const previous = await readDescriptor(
      ctx.root,
      descriptorPath,
      objectDescriptorSchema,
    );
    if (previous && previous.identity.canonical !== identity.canonical) {
      throw new AdtFlowError(
        'working_tree_diverged',
        'An indexed descriptor identity does not match the omitted object.',
        { object: identity.canonical },
      );
    }
    if (previous && previous.state !== 'omitted') {
      // A previously materialized object remains the authoritative file map.
      // Its component-level omission is retained in the partial report rather
      // than replacing known source ownership with an empty descriptor.
      await validateIndexedOwnership(ctx, identity, previous);
      accum.descriptorPaths.push(descriptorPath);
      continue;
    }
    if (previous?.state === 'omitted') {
      accum.ownedPaths.add(descriptorPath);
      accum.ownedOwners.set(descriptorPath, identity.canonical);
    }

    accum.desired.push({
      path: descriptorPath,
      content: stableJson({
        schemaVersion: 1,
        formatVersion: 1,
        identity: {
          canonical: identity.canonical,
          pgmid: identity.pgmid,
          type: identity.type,
          name: identity.name,
        },
        state: 'omitted',
        packagePath: [],
        selections: [],
        ownedFiles: [],
        omissions: entries
          .map((entry) => ({
            component: entry.component.id,
            diagnostic:
              matchedSkippedEntry(entry, skipped)?.diagnostic ??
              omissionDiagnostic(entry),
            ...(entry.sourceTransport
              ? { sourceTransport: entry.sourceTransport }
              : {}),
          }))
          .sort((left, right) =>
            compareStrings(
              `${left.component}/${left.diagnostic}/${left.sourceTransport ?? ''}`,
              `${right.component}/${right.diagnostic}/${right.sourceTransport ?? ''}`,
            ),
          ),
        configDigest: ctx.configDigest,
        formatDigest: ctx.formatDigest,
      }),
      role: 'metadata',
      owner: identity.canonical,
    });
    accum.descriptorPaths.push(descriptorPath);
  }
}

/**
 * Keep links to exact, already-materialized objects when refreshing a
 * transport inventory. Indexing must not rewrite their source or descriptor,
 * but the transport descriptor still needs them for a later exact-head reuse.
 */
async function addExistingObjectDescriptors(
  ctx: FlowContext,
  groups: ManifestContext['groups'],
  accum: CheckoutAccumulator,
): Promise<Set<string>> {
  const present = new Set<string>();
  await Promise.all(
    groups.map(async ({ identity }) => {
      const descriptorPath = objectDescriptorPath(identity);
      if (accum.descriptorPaths.includes(descriptorPath)) return;
      const descriptor = await readDescriptor(
        ctx.root,
        descriptorPath,
        objectDescriptorSchema,
      );
      if (
        descriptor?.state === 'present' &&
        descriptor.identity.canonical === identity.canonical &&
        descriptor.configDigest === ctx.configDigest &&
        descriptor.formatDigest === ctx.formatDigest
      ) {
        accum.descriptorPaths.push(descriptorPath);
        present.add(identity.canonical);
      }
    }),
  );
  return present;
}

/**
 * Inventory resolutions name the repository owner in CTS/ADT terms, which can
 * carry a subtype suffix (e.g. 'PROG/I' for an include). Descriptor
 * identities are canonical main types ('R3TR/PROG/<NAME>'), so a report that
 * forwards the raw owner never matches its own persisted descriptors. Fold
 * the owner to its main type here — the single boundary every downstream
 * report consumer reads — and leave non-source leaves, which carry no owner,
 * untouched. Optional manifest fields such as packageName are preserved;
 * only the identity trio is rewritten and no adtType/canonical leak through.
 */
function normalizedInventoryResolutions(
  resolutions: TransportSourceManifest['inventoryResolutions'],
  config: FlowConfig,
): TransportSourceManifest['inventoryResolutions'] {
  const legacy = isLegacyAbapGitFormat(config);
  return resolutions?.map((row) => {
    if (row.outcome !== 'resolved') return row;
    const { pgmid, type, name } = objectIdentity(row.repositoryObject);
    // In legacy abapgit mode a folded LIMU/REPT owner is reported as the
    // program/class identity its descriptor and files were written under.
    const foldedType = legacy ? legacyFoldedOwnerType(type) : type;
    return {
      ...row,
      repositoryObject: {
        ...row.repositoryObject,
        pgmid,
        type: foldedType,
        name,
      },
    };
  });
}

function buildCheckoutResult(
  ctx: FlowContext,
  manifest: TransportSourceManifest,
  skipped: FlowCheckoutResult['skipped'],
  derived: FlowCheckoutResult['skipped'],
  plan: RepositoryPlan,
  processed: ProcessedGroups,
): FlowCheckoutResult {
  const { descriptorPaths, reusedIndexedComponent } = processed;
  const descriptorSet = new Set(descriptorPaths);
  const sourceMoves = plan.moved.filter(
    ({ from, to }) => !from.startsWith('.adt/') && !to.startsWith('.adt/'),
  );
  const movedFrom = new Set(sourceMoves.map(({ from }) => from));
  const movedTo = new Set(sourceMoves.map(({ to }) => to));
  return {
    mode: ctx.mode,
    requestedTransports: manifest.requestedTransports,
    scopeTransports: manifest.scopeTransports,
    changed: [...plan.writes.keys()]
      .filter((path) => !descriptorSet.has(path) && !movedTo.has(path))
      .sort((a, b) => compareStrings(a, b)),
    moved: sourceMoves,
    removed: plan.removes
      .filter((path) => !path.startsWith('.adt/') && !movedFrom.has(path))
      .sort((a, b) => compareStrings(a, b)),
    unchanged: plan.unchanged.filter((path) => !descriptorSet.has(path)),
    descriptors: [...descriptorSet].sort((a, b) => compareStrings(a, b)),
    skipped,
    derived,
    ...(processed.caveats.length > 0
      ? {
          caveats: [...processed.caveats].sort(
            (left, right) =>
              compareStrings(left.object, right.object) ||
              compareStrings(left.component, right.component) ||
              compareStrings(left.diagnostic, right.diagnostic) ||
              compareStrings(
                left.sourceTransport ?? '',
                right.sourceTransport ?? '',
              ),
          ),
        }
      : {}),
    inventory: manifest.inventory,
    inventoryResolutions: normalizedInventoryResolutions(
      manifest.inventoryResolutions,
      ctx.config,
    ),
    absentObjects: processed.absentObjects,
    sapCalls: ctx.calls,
    fastPath: reusedIndexedComponent ? 'indexed-components' : 'none',
  };
}

async function checkoutFlow(
  input: FlowCheckoutInput,
  dependencies: FlowCheckoutDependencies,
): Promise<FlowCheckoutResult> {
  const ctx = createCheckoutContext(input, dependencies);
  // Requested note impact must never ride the exact-head fast path: the fast
  // path skips descriptor recomputation entirely, so prefixes changed since
  // the last run would silently keep stale impact evidence.
  const fast =
    input.verifyInventory || ctx.noteImpactPackages.length > 0
      ? undefined
      : await tryExactHeadFastPath(ctx);
  if (fast) return fast;

  let manifestContext: ManifestContext;
  try {
    manifestContext = await buildManifestAndGroups(ctx);
  } catch (error) {
    if (
      input.indexOnInexact === true &&
      error instanceof AdtFlowError &&
      error.code === 'manifest_inexact'
    ) {
      return indexFlow({ ...input, mode: input.mode }, dependencies);
    }
    throw error;
  }
  const pendingOwnership = await buildPendingOwnership(
    ctx,
    manifestContext.groups,
    manifestContext.srcFilesByObject,
  );
  const processed = await processAllGroups(
    ctx,
    manifestContext,
    pendingOwnership,
  );
  await addOmittedObjectDescriptors(
    ctx,
    manifestContext.manifest,
    [...manifestContext.skipped, ...processed.skippedUnowned],
    processed,
  );
  await addTransportDescriptors(
    ctx,
    manifestContext.manifest,
    processed,
    ((manifestContext.skipped.length > 0 ||
      processed.skippedUnowned.length > 0) &&
      ctx.partial) ||
      hasDmeeLoadOmission(processed.skippedUnowned),
  );
  await addNoteDescriptors(ctx, manifestContext.manifest, processed);
  processed.desired.sort((left, right) =>
    compareStrings(left.path, right.path),
  );
  const plan = await planRepositoryChanges(
    ctx.root,
    processed.desired,
    processed.ownedPaths,
    processed.ownedOwners,
  );
  await applyRepositoryPlan(ctx.root, plan);
  return buildCheckoutResult(
    ctx,
    manifestContext.manifest,
    [...manifestContext.skipped, ...processed.skippedUnowned],
    manifestContext.derived,
    plan,
    processed,
  );
}

async function isIndexedBaseObjectAbsent(
  ctx: FlowContext,
  manifestContext: ManifestContext,
  presentDescriptors: ReadonlySet<string>,
  group: ManifestContext['groups'][number],
): Promise<boolean> {
  const { identity, entries } = group;
  if (
    !entries.every((entry) => entry.exact && entry.changeKind === 'added') ||
    presentDescriptors.has(identity.canonical)
  ) {
    return false;
  }

  const key = formatFileOwnershipKey(identity);
  const ownedMatches = filterOwnedPaths(
    manifestContext.srcFilesByObject.get(key) ?? [],
    identity,
    ctx.dependencies.format,
  );
  if (ownedMatches.length > 0) return false;

  if ((ctx.config.include?.applicationComponents?.length ?? 0) === 0) {
    return true;
  }

  try {
    const model = await manifestContext.metadataLimiter.run(() =>
      ctx.dependencies.loadObject(identity),
    );
    ctx.calls.metadata += model.metadataCalls ?? 1;
    return !isApplicationComponentExcluded(ctx.config, model);
  } catch {
    // Do not claim absence when the application-component filter cannot be evaluated.
    return false;
  }
}

async function indexedBaseAbsentObjects(
  ctx: FlowContext,
  manifestContext: ManifestContext,
  presentDescriptors: ReadonlySet<string>,
): Promise<string[]> {
  const absent = await Promise.all(
    manifestContext.groups.map(async (group) =>
      (await isIndexedBaseObjectAbsent(
        ctx,
        manifestContext,
        presentDescriptors,
        group,
      ))
        ? group.identity.canonical
        : undefined,
    ),
  );
  return absent
    .filter((identity): identity is string => identity !== undefined)
    .sort(compareStrings);
}

async function indexFlow(
  input: FlowIndexInput,
  dependencies: FlowCheckoutDependencies,
): Promise<FlowCheckoutResult> {
  // Reuse partial manifest classification so inexact entries become durable
  // omissions, but deliberately skip every source/materialization path.
  const ctx = createFlowContext(
    { ...input, mode: input.mode ?? 'head', partial: true },
    dependencies,
  );
  const manifestContext = await buildManifestAndGroups(ctx, false);
  const indexed: ProcessedGroups = {
    desired: [],
    descriptorPaths: [],
    ownedPaths: new Set<string>(),
    ownedOwners: new Map<string, string>(),
    reusedIndexedComponent: false,
    absentObjects: [],
    skippedUnowned: [],
    caveats: [],
  };
  await addOmittedObjectDescriptors(
    ctx,
    manifestContext.manifest,
    [...manifestContext.skipped, ...indexed.skippedUnowned],
    indexed,
  );
  const presentDescriptors = await addExistingObjectDescriptors(
    ctx,
    manifestContext.groups,
    indexed,
  );
  if (ctx.mode === 'base') {
    indexed.absentObjects = await indexedBaseAbsentObjects(
      ctx,
      manifestContext,
      presentDescriptors,
    );
  }
  await addTransportDescriptors(ctx, manifestContext.manifest, indexed, true);
  await addNoteDescriptors(ctx, manifestContext.manifest, indexed);
  indexed.desired.sort((left, right) => compareStrings(left.path, right.path));
  const plan = await planRepositoryChanges(
    ctx.root,
    indexed.desired,
    indexed.ownedPaths,
    indexed.ownedOwners,
  );
  await applyRepositoryPlan(ctx.root, plan);
  return {
    ...buildCheckoutResult(
      ctx,
      manifestContext.manifest,
      manifestContext.skipped,
      manifestContext.derived,
      plan,
      indexed,
    ),
    indexedOnly: true,
  };
}

export function createAdtFlowService(
  dependencies: FlowCheckoutDependencies,
): AdtFlowService {
  return {
    async reconcileDeletions(input): Promise<FlowDeletionResult> {
      return withWorkspaceLock(input.root, () => {
        const ctx = createFlowContext(
          {
            root: input.root,
            transports: [...input.evidence.requestedTransports],
            mode: 'head',
            config: input.config,
          },
          dependencies,
        );
        return reconcileCtsDeletions(
          input,
          dependencies.format,
          ctx.configDigest,
          ctx.formatDigest,
        );
      });
    },
    async checkout(input, hooks): Promise<FlowCheckoutResult> {
      return withWorkspaceLock(input.root, async () => {
        await hooks?.beforeCheckout?.();
        const result = await checkoutFlow(input, dependencies);
        await hooks?.afterCheckout?.(result);
        return result;
      });
    },
    async index(input): Promise<FlowCheckoutResult> {
      return withWorkspaceLock(input.root, () =>
        indexFlow(input, dependencies),
      );
    },
  };
}

export { normalizeNoteImpactPackages } from './note-impact';
