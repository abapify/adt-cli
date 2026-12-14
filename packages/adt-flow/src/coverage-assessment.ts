import { z } from 'zod';
import { compareStrings } from './deterministic';
import { objectIdentity } from './identity';
import {
  objectDescriptorSchema,
  transportObjectInventoryEntrySchema,
} from './schemas';
import { AdtFlowError, type FlowSkippedObject } from './types';

/**
 * Validated coverage assessment for a persisted checkout report.
 *
 * Pure contract: the caller supplies object descriptor payloads and verified
 * file evidence (path -> sha256, or an explicit null for verified absence).
 * The assessment neither reads the filesystem, nor runs Git, nor acquires
 * source, nor decides review policy. A report-storage failure is the
 * caller's boundary: it passes a missing report and receives `unknown`.
 */
export interface FlowCoverageAssessmentInput {
  report: unknown;
  descriptors: readonly unknown[];
  fileEvidence: ReadonlyMap<string, string | null>;
}

export interface FlowCoverageInventoryMapping {
  /**
   * Source-relevant inventory rows. Rows with an explicit non-source
   * resolution are intentionally excluded; the persisted report inventory and
   * inventoryResolutions remain their audit trail.
   */
  entries: number;
  mapped: number;
}

export interface FlowCoverageFiles {
  acquired: string[];
  deleted: string[];
  diverged: string[];
  unverified: string[];
}

export interface FlowCoverageAssessment {
  schemaVersion: 1;
  status: 'complete' | 'partial';
  mode: 'base' | 'head';
  requestedTransports: string[];
  scopeTransports: string[];
  indexedOnly: boolean;
  sourceExactness: 'verified' | 'inexact' | 'unverified' | 'indexed-only';
  inventory: FlowCoverageInventoryMapping;
  files: FlowCoverageFiles;
  omissions: FlowSkippedObject[];
  /** Materialized immutable-derived provenance caveats; these are not omissions. */
  derived: FlowSkippedObject[];
  /** Successfully materialized inexact evidence; never exact provenance. */
  caveats?: FlowSkippedObject[];
}

export type FlowCoverageUnknownReason = 'missing-report' | 'unsupported-report';

export interface FlowCoverageUnknownAssessment {
  schemaVersion: 1;
  status: 'unknown';
  reason: FlowCoverageUnknownReason;
}

export type FlowCoverageAssessmentResult =
  FlowCoverageAssessment | FlowCoverageUnknownAssessment;

const identitySchema = z.object({
  pgmid: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
});

const diagnosticSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
});

const resolutionSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('resolved'),
    object: identitySchema,
    sourceTransport: z.string().min(1),
    repositoryObject: identitySchema,
  }),
  z.object({
    outcome: z.literal('non-source'),
    object: identitySchema,
    sourceTransport: z.string().min(1),
  }),
  z.object({
    outcome: z.literal('unresolved'),
    object: identitySchema,
    sourceTransport: z.string().min(1),
    diagnostic: diagnosticSchema,
  }),
]);

const skippedSchema = z.object({
  object: z.string().min(1),
  component: z.string().min(1),
  diagnostic: z.string().min(1),
  sourceTransport: z.string().min(1).optional(),
});

const derivedSchema = skippedSchema.extend({
  diagnostic: z.literal('SOURCE_COMPONENT_SCOPE_DERIVED'),
});

const reportSchema = z.object({
  schemaVersion: z.literal(1),
  coverageVersion: z.literal(1),
  mode: z.enum(['base', 'head']),
  requestedTransports: z.array(z.string().min(1)),
  scopeTransports: z.array(z.string().min(1)),
  descriptors: z.array(z.string().min(1)),
  indexedOnly: z.boolean(),
  skipped: z.array(skippedSchema),
  inventory: z.array(transportObjectInventoryEntrySchema).optional(),
  inventoryResolutions: z.array(resolutionSchema).optional(),
  absentObjects: z.array(z.string().min(1)).optional(),
  derived: z.array(derivedSchema).optional(),
  caveats: z.array(skippedSchema).optional(),
});

type CoverageReport = z.infer<typeof reportSchema>;

type Descriptor = z.infer<typeof objectDescriptorSchema>;
type OwnedFile = Descriptor['ownedFiles'][number];

interface FileClassification {
  bucket: keyof FlowCoverageFiles;
  divergence?: FlowSkippedObject;
}

const omitted = (
  object: string,
  component: string,
  diagnostic: string,
  sourceTransport?: string,
): FlowSkippedObject => ({
  object,
  component,
  diagnostic,
  ...(sourceTransport === undefined ? {} : { sourceTransport }),
});

const categoryOrder = {
  absent: 0,
  skipped: 1,
  unmapped: 2,
  derived: 3,
  diverged: 4,
} as const;

function canonicalIdentity(identity: {
  pgmid: string;
  type: string;
  name: string;
}): string {
  return `${identity.pgmid}/${identity.type}/${identity.name}`;
}

const hashEvidenceValueSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .nullable();

type HashEvidence =
  | { readonly state: 'missing' }
  | { readonly state: 'deleted' }
  | { readonly state: 'present'; readonly hash: string };

function requireHashEvidence(
  evidence: ReadonlyMap<string, string | null>,
  path: string,
): HashEvidence {
  if (!evidence.has(path)) return { state: 'missing' };
  const parsed = hashEvidenceValueSchema.safeParse(evidence.get(path));
  if (!parsed.success) {
    throw new AdtFlowError('invalid_input', 'Invalid coverage file hash.', {
      path,
    });
  }
  if (typeof parsed.data === 'string') {
    return { state: 'present', hash: parsed.data };
  }
  return { state: 'deleted' };
}

/**
 * Equality for equal-length sha256 hex digests with bounded XOR accumulation:
 * the comparison does not exit early on the first differing byte, so the
 * running time does not depend on where digests diverge. Lengths are public
 * knowledge for fixed-width digests, so unequal input rejects up front.
 */
function sha256HexEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function assertUniqueOwnedPaths(descriptor: Descriptor): void {
  const paths = new Set<string>();
  for (const file of descriptor.ownedFiles) {
    const portablePath = file.path.toLowerCase();
    if (paths.has(portablePath)) {
      throw new AdtFlowError(
        'path_collision',
        'Duplicate owned path in flow descriptor.',
        { path: file.path },
      );
    }
    paths.add(portablePath);
  }
}

function parseDescriptors(values: readonly unknown[]): Descriptor[] {
  return values.map((value) => {
    const parsed = objectDescriptorSchema.safeParse(value);
    if (!parsed.success) {
      throw new AdtFlowError(
        'invalid_input',
        'A flow descriptor uses an unsupported or invalid schema.',
        { issues: parsed.error.issues },
      );
    }
    assertUniqueOwnedPaths(parsed.data);
    return parsed.data;
  });
}

function parseReport(report: unknown): CoverageReport | undefined {
  if (report === undefined) return undefined;
  if (report === null || typeof report !== 'object') return undefined;
  const parsed = reportSchema.safeParse(report);
  return parsed.success ? parsed.data : undefined;
}

type InventoryResolution = NonNullable<
  CoverageReport['inventoryResolutions']
>[number];
type UnresolvedInventoryResolution = Extract<
  InventoryResolution,
  { outcome: 'unresolved' }
>;

function unresolvedResolutions(
  report: CoverageReport,
): UnresolvedInventoryResolution[] {
  return (report.inventoryResolutions ?? []).filter(
    (row): row is UnresolvedInventoryResolution => row.outcome === 'unresolved',
  );
}

function skippedMatchesResolution(
  row: FlowSkippedObject,
  resolution: UnresolvedInventoryResolution,
): boolean {
  const object = row.object.toUpperCase();
  const sameObject =
    object ===
      `${resolution.object.type}/${resolution.object.name}`.toUpperCase() ||
    object === canonicalIdentity(resolution.object).toUpperCase();
  return (
    sameObject &&
    row.component === 'object' &&
    row.diagnostic === resolution.diagnostic.code &&
    row.sourceTransport === resolution.sourceTransport
  );
}

/**
 * Repository owners whose manifest entries the report skipped.
 *
 * A skipped row names only its winning CTS leaf (`TYPE/NAME`), while the
 * report inventory carries every leaf that deduplicated onto the same
 * repository owner. The owner is recovered from the report's own resolved
 * inventory resolutions: a skipped row matches the resolution of its leaf
 * (same source transport, identity `LIMU/<object>`, `R3TR/<object>` or the
 * raw object string), and the resolution's repository owner inherits the
 * skip so sibling leaves are recognized as skipped instead of unmapped.
 *
 * The inheritance is bounded: only whole-object-level skips (`object`,
 * `main` or `metadata` components) may cover an owner — a companion-only
 * skip (e.g. `definitions` alongside a materialized `main`) must not mask
 * a missing owner descriptor. And `LIMU FUNC` resolutions are excluded:
 * function modules stay independent manifest entries even though their
 * resolution reports the owning `R3TR FUGR` group, so one skipped `FUNC`
 * leaf must not mask its sibling `FUNC` leaves or the group itself. An
 * ambiguous owner match inherits nothing — the leaves keep their ordinary
 * classification instead of inventing coverage.
 */
const SKIPPED_OWNER_COMPONENTS = new Set(['object', 'main', 'metadata']);

function skippedOwnerSet(report: CoverageReport): Set<string> {
  const owners = new Set<string>();
  const resolutions = (report.inventoryResolutions ?? []).filter(
    (row) => row.outcome === 'resolved',
  );
  for (const row of report.skipped) {
    if (row.sourceTransport === undefined) continue;
    if (!SKIPPED_OWNER_COMPONENTS.has(row.component)) continue;
    const leafKeys = new Set(
      [row.object, `LIMU/${row.object}`, `R3TR/${row.object}`].map((key) =>
        key.toUpperCase(),
      ),
    );
    const matchedOwners = new Set(
      resolutions
        .filter(
          (resolution) =>
            resolution.sourceTransport === row.sourceTransport &&
            // `LIMU FUNC` leaves do not deduplicate onto `R3TR FUGR/<GROUP>`:
            // each function module stays an independent manifest entry.
            resolution.object.type.trim().toUpperCase() !== 'FUNC' &&
            leafKeys.has(canonicalIdentity(resolution.object).toUpperCase()),
        )
        .map(
          (resolution) => objectIdentity(resolution.repositoryObject).canonical,
        ),
    );
    const [owner] = matchedOwners;
    // Ambiguous owner matches inherit nothing: two different repository
    // owners cannot both be proven by one skipped leaf. A single match
    // always carries a defined owner, so no extra guard is needed.
    if (matchedOwners.size === 1) owners.add(owner);
  }
  return owners;
}

function ownerLookup(
  report: CoverageReport,
  descriptors: readonly Descriptor[],
) {
  return {
    byIdentity: new Set(
      descriptors.map((descriptor) => descriptor.identity.canonical),
    ),
    resolutions: new Map(
      (report.inventoryResolutions ?? [])
        .filter((row) => row.outcome === 'resolved')
        .map((row) => [canonicalIdentity(row.object), row.repositoryObject]),
    ),
    unresolved: new Set(
      unresolvedResolutions(report).map((row) => canonicalIdentity(row.object)),
    ),
    nonSource: new Set(
      (report.inventoryResolutions ?? [])
        .filter((row) => row.outcome === 'non-source')
        .map((row) => canonicalIdentity(row.object)),
    ),
    skippedKeys: new Set(
      report.skipped.flatMap((row) => [
        row.object.toUpperCase(),
        `R3TR/${row.object.toUpperCase()}`,
      ]),
    ),
    skippedOwners: skippedOwnerSet(report),
    absent: new Set((report.absentObjects ?? []).map((row) => row)),
  };
}

type OwnerLookup = ReturnType<typeof ownerLookup>;

function resolvedOwnership(
  entry: { pgmid: string; type: string; name: string },
  lookup: OwnerLookup,
): string | undefined {
  const identity = canonicalIdentity(entry);
  if (lookup.byIdentity.has(identity)) return identity;
  const owner = lookup.resolutions.get(identity);
  if (owner === undefined) return undefined;
  // Normalize the raw report owner through objectIdentity: a raw ADK report
  // can carry a subtype suffix (e.g. 'PROG/I') or unnormalized casing, while
  // descriptor identities are canonical main types ('R3TR/PROG/<NAME>').
  // Manifest-object keys (LIMU leaves etc.) above stay exact.
  const ownerIdentity = objectIdentity(owner).canonical;
  return lookup.byIdentity.has(ownerIdentity) ? ownerIdentity : undefined;
}

function inventoryOwnerSkipped(
  entry: { pgmid: string; type: string; name: string },
  lookup: OwnerLookup,
): boolean {
  const owner = lookup.resolutions.get(canonicalIdentity(entry));
  return (
    owner !== undefined &&
    lookup.skippedOwners.has(objectIdentity(owner).canonical)
  );
}

function inventoryCoverage(
  entry: { pgmid: string; type: string; name: string },
  lookup: OwnerLookup,
): 'claimed' | 'absent' | 'skipped' | 'unmapped' | 'non-source' {
  const identity = canonicalIdentity(entry);
  if (lookup.unresolved.has(identity)) return 'skipped';
  if (lookup.nonSource.has(identity)) return 'non-source';
  if (resolvedOwnership(entry, lookup) !== undefined) return 'claimed';
  if (lookup.absent.has(identity)) return 'absent';
  if (lookup.skippedKeys.has(identity.toUpperCase())) return 'skipped';
  // A leaf whose resolved repository owner is itself skipped shares that
  // skip: the manifest processes one owner once, so sibling leaves of the
  // same owner (e.g. LIMU CLSD and LIMU CINC of one class) must not be
  // reported as unmapped when only the winning leaf carries the skip row.
  if (inventoryOwnerSkipped(entry, lookup)) return 'skipped';
  return 'unmapped';
}

function mapInventory(
  report: CoverageReport,
  descriptors: readonly Descriptor[],
): {
  counts: FlowCoverageInventoryMapping;
  unmapped: FlowSkippedObject[];
  claimed: Set<string>;
} {
  const lookup = ownerLookup(report, descriptors);
  const inventory = report.inventory ?? [];
  const unmapped: FlowSkippedObject[] = [];
  const claimed = new Set<string>();
  let entries = 0;
  let mapped = 0;
  for (const entry of inventory) {
    const coverage = inventoryCoverage(entry, lookup);
    if (coverage === 'non-source') continue;
    entries += 1;
    if (coverage === 'unmapped') {
      unmapped.push(
        omitted(
          canonicalIdentity(entry),
          'object',
          'COVERAGE_OWNERSHIP_UNMAPPED',
          entry.sourceTransport,
        ),
      );
      continue;
    }
    claimed.add(canonicalIdentity(entry));
    const owner = lookup.resolutions.get(canonicalIdentity(entry));
    if (owner) claimed.add(objectIdentity(owner).canonical);
    mapped += 1;
  }
  return { counts: { entries, mapped }, unmapped, claimed };
}

function uninventoriedDescriptors(
  descriptors: readonly Descriptor[],
  claimed: ReadonlySet<string>,
): FlowSkippedObject[] {
  return descriptors
    .filter((descriptor) => !claimed.has(descriptor.identity.canonical))
    .map((descriptor) =>
      omitted(
        descriptor.identity.canonical,
        'object',
        'COVERAGE_OWNERSHIP_UNINVENTORIED',
      ),
    );
}

function fileDivergence(
  descriptor: Descriptor,
  file: OwnedFile,
): FlowSkippedObject {
  return omitted(
    descriptor.identity.canonical,
    file.role === 'source' ? file.sourceComponent : file.role,
    'COVERAGE_FILE_DIVERGED',
  );
}

function classifyOwnedFile(
  descriptor: Descriptor,
  file: OwnedFile,
  evidence: ReadonlyMap<string, string | null>,
): FileClassification {
  const evidenceState = requireHashEvidence(evidence, file.path);
  switch (evidenceState.state) {
    case 'missing':
      return { bucket: 'unverified' };
    case 'deleted':
      return {
        bucket: 'deleted',
        divergence: fileDivergence(descriptor, file),
      };
    case 'present':
      return sha256HexEqual(evidenceState.hash, file.hash)
        ? { bucket: 'acquired' }
        : { bucket: 'diverged', divergence: fileDivergence(descriptor, file) };
  }
}

function recordClassifiedFile(
  files: FlowCoverageFiles,
  divergences: FlowSkippedObject[],
  file: OwnedFile,
  classification: FileClassification,
): void {
  files[classification.bucket].push(file.path);
  if (classification.divergence) divergences.push(classification.divergence);
}

function classifyFiles(
  descriptors: readonly Descriptor[],
  evidence: ReadonlyMap<string, string | null>,
): { files: FlowCoverageFiles; divergences: FlowSkippedObject[] } {
  const files: FlowCoverageFiles = {
    acquired: [],
    deleted: [],
    diverged: [],
    unverified: [],
  };
  const divergences: FlowSkippedObject[] = [];
  for (const descriptor of descriptors) {
    for (const file of descriptor.ownedFiles) {
      recordClassifiedFile(
        files,
        divergences,
        file,
        classifyOwnedFile(descriptor, file, evidence),
      );
    }
  }
  const sortedFiles: FlowCoverageFiles = {
    acquired: files.acquired.sort(compareStrings),
    deleted: files.deleted.sort(compareStrings),
    diverged: files.diverged.sort(compareStrings),
    unverified: files.unverified.sort(compareStrings),
  };
  return { files: sortedFiles, divergences };
}

function sortOmissions(rows: FlowSkippedObject[]): FlowSkippedObject[] {
  return rows
    .map((row) => ({ row, category: categoryIndex(row) }))
    .sort(
      (a, b) =>
        a.category - b.category ||
        compareStrings(a.row.object, b.row.object) ||
        compareStrings(a.row.component, b.row.component) ||
        compareStrings(a.row.diagnostic, b.row.diagnostic) ||
        compareStrings(
          a.row.sourceTransport ?? '',
          b.row.sourceTransport ?? '',
        ),
    )
    .map((entry) => entry.row);
}

function categoryIndex(row: FlowSkippedObject): number {
  switch (row.diagnostic) {
    case 'COVERAGE_ABSENT_OBJECT':
      return categoryOrder.absent;
    case 'COVERAGE_OWNERSHIP_UNINVENTORIED':
    case 'COVERAGE_OWNERSHIP_UNMAPPED':
      return categoryOrder.unmapped;
    case 'COVERAGE_FILE_DIVERGED':
      return categoryOrder.diverged;
    case 'SOURCE_COMPONENT_SCOPE_DERIVED':
      return categoryOrder.derived;
    default:
      return categoryOrder.skipped;
  }
}

/**
 * Assess persisted checkout coverage. Missing or unsupported reports resolve
 * to `unknown`; everything else is validated and classified from typed
 * omissions. This function neither proves Git history nor authorizes
 * mutation.
 */
export function assessFlowCheckoutCoverage(
  input: FlowCoverageAssessmentInput,
): FlowCoverageAssessmentResult {
  const parsed = parseReport(input.report);
  if (parsed === undefined) return unknownAssessment(input.report);
  return assessValidatedReport(parsed, input);
}

function unknownAssessment(report: unknown): FlowCoverageUnknownAssessment {
  return {
    schemaVersion: 1,
    status: 'unknown',
    reason: report === undefined ? 'missing-report' : 'unsupported-report',
  };
}

/**
 * Descriptor-level caveats are independent provenance evidence: a stale or
 * partial report can predate the descriptor that records them, so exactness
 * and completeness must never depend on report-level caveats alone.
 */
function collectDescriptorCaveats(
  descriptors: readonly Descriptor[],
): FlowSkippedObject[] {
  return descriptors.flatMap((descriptor) =>
    (descriptor.caveats ?? []).map((caveat) => ({
      object: `${descriptor.identity.type}/${descriptor.identity.name}`,
      component: caveat.component,
      diagnostic: caveat.diagnostic,
      ...(caveat.sourceTransport === undefined
        ? {}
        : { sourceTransport: caveat.sourceTransport }),
    })),
  );
}

function compareCaveats(a: FlowSkippedObject, b: FlowSkippedObject): number {
  return (
    compareStrings(a.object, b.object) ||
    compareStrings(a.component, b.component) ||
    compareStrings(a.diagnostic, b.diagnostic) ||
    compareStrings(a.sourceTransport ?? '', b.sourceTransport ?? '')
  );
}

function caveatKey(row: FlowSkippedObject): string {
  return JSON.stringify([
    row.object,
    row.component,
    row.diagnostic,
    row.sourceTransport ?? '',
  ]);
}

/**
 * Merge report-level and descriptor-level caveat rows. Rows already present
 * as report-level evidence are not duplicated when the descriptor records
 * the same caveat for the same object, component and diagnostic.
 */
function mergeCaveats(
  reportCaveats: readonly FlowSkippedObject[],
  descriptorCaveats: readonly FlowSkippedObject[],
): FlowSkippedObject[] {
  const seen = new Set(reportCaveats.map(caveatKey));
  const merged = [...reportCaveats];
  for (const row of descriptorCaveats) {
    const key = caveatKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(row);
  }
  return merged.sort(compareCaveats);
}

function assessValidatedReport(
  parsed: CoverageReport,
  input: FlowCoverageAssessmentInput,
): FlowCoverageAssessment {
  const descriptors = parseDescriptors(input.descriptors);
  const mapping = mapInventory(parsed, descriptors);
  const { files, divergences } = coverageFiles(parsed, descriptors, input);
  const unresolved = unresolvedResolutions(parsed);
  const unresolvedWithoutSkippedOmission = unresolved.filter(
    (resolution) =>
      !parsed.skipped.some((row) => skippedMatchesResolution(row, resolution)),
  );
  const omissions = sortOmissions([
    ...(parsed.absentObjects ?? []).map((object) =>
      omitted(object, 'object', 'COVERAGE_ABSENT_OBJECT'),
    ),
    ...parsed.skipped,
    ...unresolvedWithoutSkippedOmission.map((resolution) =>
      omitted(
        canonicalIdentity(resolution.object),
        'object',
        resolution.diagnostic.code,
        resolution.sourceTransport,
      ),
    ),
    ...mapping.unmapped,
    ...uninventoriedDescriptors(descriptors, mapping.claimed),
    ...divergences,
  ]);
  const derived = sortOmissions([...(parsed.derived ?? [])]);
  const caveats = mergeCaveats(
    parsed.caveats ?? [],
    collectDescriptorCaveats(descriptors),
  );
  // Exactness precedence: indexed-only mode never verifies source evidence,
  // so its label wins first; unverified files outrank inexact caveats;
  // any caveat evidence (report- or descriptor-level) demotes verified to
  // inexact. Indexed-only keeps its label but caveats still force partial.
  const sourceExactness = parsed.indexedOnly
    ? ('indexed-only' as const)
    : files.unverified.length
      ? ('unverified' as const)
      : caveats.length > 0
        ? ('inexact' as const)
        : ('verified' as const);
  return {
    schemaVersion: 1,
    status: coverageStatus(parsed, files, omissions, caveats.length),
    mode: parsed.mode,
    requestedTransports: [...parsed.requestedTransports],
    scopeTransports: [...parsed.scopeTransports],
    indexedOnly: parsed.indexedOnly,
    sourceExactness,
    inventory: mapping.counts,
    files,
    omissions,
    derived,
    ...(caveats.length > 0 ? { caveats } : {}),
  };
}

function coverageFiles(
  parsed: CoverageReport,
  descriptors: readonly Descriptor[],
  input: FlowCoverageAssessmentInput,
): { files: FlowCoverageFiles; divergences: FlowSkippedObject[] } {
  if (parsed.indexedOnly) {
    return {
      files: { acquired: [], deleted: [], diverged: [], unverified: [] },
      divergences: [],
    };
  }
  return classifyFiles(descriptors, input.fileEvidence);
}

function coverageStatus(
  parsed: CoverageReport,
  files: FlowCoverageFiles,
  omissions: readonly FlowSkippedObject[],
  caveatCount: number,
): 'complete' | 'partial' {
  return omissions.length === 0 &&
    caveatCount === 0 &&
    files.diverged.length === 0 &&
    (parsed.indexedOnly || files.unverified.length === 0)
    ? 'complete'
    : 'partial';
}
