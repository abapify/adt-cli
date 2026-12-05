/**
 * Optional where-used impact enrichment for SAP Note descriptors.
 *
 * When a run opts into `noteImpactPackages`, every touched object is resolved
 * to its ADT URI and analyzed with the ADT usageReferences service, filtered
 * to the requested package prefixes. Resolution and search failures fail
 * open per object (`unresolved`/`error` statuses) and never abort the
 * checkout; usage results are memoized per resolved URI so sibling members
 * on one object trigger a single SAP call.
 */
import {
  filterReferencesByPackagePrefixes,
  type UsageReference,
  type UsageReferencesResult,
} from '@abapify/adt-client';
import { compareStrings, stableJson } from './deterministic';
import type {
  NoteImpactedCaller,
  NoteImpact,
  NoteObjectImpact,
  NoteTouchedObject,
} from './schemas';
import type { FlowCheckoutDependencies } from './types';

/** Structural inventory row shared by manifests and transport descriptors. */
export interface ImpactInventoryRow {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
  sourceTransport: string;
}

/**
 * Normalize requested where-used package prefixes: trim, drop blanks,
 * uppercase, deduplicate, and sort so persisted impact evidence and prefix
 * matching are deterministic regardless of CLI spelling.
 */
export function normalizeNoteImpactPackages(
  values: readonly string[],
): string[] {
  return [
    ...new Set(
      values.map((value) => value.trim().toUpperCase()).filter(Boolean),
    ),
  ].sort((a, b) => compareStrings(a, b));
}

/** Fail-open error text for one object's impact evidence. */
export function noteImpactErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const trimmed = message.trim();
  return trimmed || 'Unknown error';
}

/**
 * Prefer the server-declared result count; fall back to the parsed reference
 * count when `numberOfResults` is absent or not a plain non-negative integer.
 */
export function noteImpactTotalReferences(
  usage: UsageReferencesResult,
): number {
  const raw = usage.numberOfResults?.trim();
  if (raw && /^\d+$/.test(raw)) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return usage.references.length;
}

/** Deterministic ordering for persisted caller evidence. */
function compareImpactedCallers(
  left: NoteImpactedCaller,
  right: NoteImpactedCaller,
): number {
  return (
    compareStrings(left.packageName ?? '', right.packageName ?? '') ||
    compareStrings(left.name, right.name) ||
    compareStrings(left.type ?? '', right.type ?? '') ||
    compareStrings(left.uri ?? '', right.uri ?? '') ||
    compareStrings(left.usageInformation ?? '', right.usageInformation ?? '')
  );
}

/** Map matching references into sorted, deduplicated caller evidence. */
export function noteImpactCallers(
  references: readonly UsageReference[],
): NoteImpactedCaller[] {
  const seen = new Set<string>();
  const callers: NoteImpactedCaller[] = [];
  for (const reference of references) {
    const caller = impactedCallerFrom(reference);
    if (!caller) continue;
    const key = stableJson(caller);
    if (seen.has(key)) continue;
    seen.add(key);
    callers.push(caller);
  }
  return callers.sort(compareImpactedCallers);
}

/** A typed caller from one usage reference, or undefined without a name. */
function impactedCallerFrom(
  reference: UsageReference,
): NoteImpactedCaller | undefined {
  const name = reference.name?.trim();
  if (!name) return undefined;
  const caller: NoteImpactedCaller = { name };
  attachOptionalCallerFields(caller, reference);
  return caller;
}

/** Optional caller fields copied from a usage reference when present. */
const CALLER_FIELDS = [
  'type',
  'uri',
  'packageName',
  'usageInformation',
] as const;

/** Fill the optional caller fields, dropping blank values. */
function attachOptionalCallerFields(
  caller: NoteImpactedCaller,
  reference: UsageReference,
): void {
  for (const field of CALLER_FIELDS) {
    const value = reference[field]?.trim();
    if (value) caller[field] = value;
  }
}

/** Ports that connect note impact enrichment to the authenticated client. */
export interface NoteImpactPorts {
  prefixes: readonly string[];
  resolveNoteObjectUri: NonNullable<
    FlowCheckoutDependencies['resolveNoteObjectUri']
  >;
  findUsageReferences: NonNullable<
    FlowCheckoutDependencies['findUsageReferences']
  >;
  /** One usageReferences call per resolved URI, shared across the whole run. */
  usageCache: Map<string, Promise<UsageReferencesResult | { error: string }>>;
}

/** Build the impact ports, or undefined when the run opted out. */
export function createNoteImpactPorts(ctx: {
  noteImpactPackages: readonly string[];
  dependencies: FlowCheckoutDependencies;
}): NoteImpactPorts | undefined {
  if (ctx.noteImpactPackages.length === 0) return undefined;
  const { resolveNoteObjectUri, findUsageReferences } = ctx.dependencies;
  if (!resolveNoteObjectUri || !findUsageReferences) return undefined;
  return {
    prefixes: ctx.noteImpactPackages,
    resolveNoteObjectUri,
    findUsageReferences,
    usageCache: new Map(),
  };
}

/** Memoized usageReferences lookup; failures are cached as typed errors. */
function cachedUsageReferences(
  ports: NoteImpactPorts,
  resolvedUri: string,
): Promise<UsageReferencesResult | { error: string }> {
  let entry = ports.usageCache.get(resolvedUri);
  if (!entry) {
    entry = ports
      .findUsageReferences({ uri: resolvedUri, maxResults: 500 })
      .then(
        (result) => result,
        (error: unknown): { error: string } => ({
          error: noteImpactErrorMessage(error),
        }),
      );
    ports.usageCache.set(resolvedUri, entry);
  }
  return entry;
}

/** Normalized (pgmid, type, name) identity key of one object reference. */
function impactIdentityKey(ref: {
  pgmid: string;
  type: string;
  name: string;
}): string {
  return JSON.stringify([
    ref.pgmid.trim().toUpperCase(),
    ref.type.trim().toUpperCase(),
    ref.name.trim().toUpperCase(),
  ]);
}

/** Normalized (pgmid, type, name) identity of an inventory row, or undefined when blank. */
function normalizedInventoryIdentity(
  row: ImpactInventoryRow,
): { pgmid: string; type: string; name: string } | undefined {
  const pgmid = row.pgmid.trim().toUpperCase();
  const type = row.type.trim().toUpperCase();
  const name = row.name.trim().toUpperCase();
  if (!pgmid || !type || !name) return undefined;
  return { pgmid, type, name };
}

/**
 * One safe inventory URI per normalized object identity (first wins), as a
 * lookup over touched objects. Inventory URIs are the zero-network
 * resolution evidence for touched objects; rows with blank identity parts
 * carry no addressable identity.
 */
export function inventoryUriLookup(
  inventory: readonly ImpactInventoryRow[],
): (touched: NoteTouchedObject) => string | undefined {
  const uris = new Map<string, string>();
  for (const row of inventory) {
    const uri = row.uri?.trim();
    const identity = normalizedInventoryIdentity(row);
    if (!uri || !identity) continue;
    const key = JSON.stringify([identity.pgmid, identity.type, identity.name]);
    if (!uris.has(key)) uris.set(key, uri);
  }
  return (touched) => uris.get(impactIdentityKey(touched));
}

/** Compute the fail-open where-used impact for one touched object. */
async function computeNoteObjectImpact(
  ports: NoteImpactPorts,
  touched: NoteTouchedObject,
  inventoryUri: string | undefined,
): Promise<NoteObjectImpact> {
  const identity = {
    pgmid: touched.pgmid,
    type: touched.type,
    name: touched.name,
  };
  let resolvedUri: string | undefined;
  try {
    resolvedUri = await ports.resolveNoteObjectUri({
      ...touched,
      ...(inventoryUri ? { uri: inventoryUri } : {}),
    });
  } catch (error) {
    return {
      ...identity,
      status: 'error',
      callers: [],
      error: noteImpactErrorMessage(error),
    };
  }
  if (!resolvedUri) {
    return { ...identity, status: 'unresolved', callers: [] };
  }
  const usage = await cachedUsageReferences(ports, resolvedUri);
  if ('error' in usage) {
    return {
      ...identity,
      status: 'error',
      resolvedUri,
      callers: [],
      error: usage.error,
    };
  }
  return {
    ...identity,
    status: 'analyzed',
    resolvedUri,
    callers: noteImpactCallers(
      filterReferencesByPackagePrefixes(usage.references, ports.prefixes),
    ),
    totalReferences: noteImpactTotalReferences(usage),
  };
}

/**
 * Where-used impact for every touched object, computed concurrently with
 * per-URI memoization. Callers pass the touched objects in their persisted
 * (sorted) order so the impact list stays deterministic.
 */
export async function computeNoteImpact(
  ports: NoteImpactPorts,
  touchedObjects: readonly NoteTouchedObject[],
  inventory: readonly ImpactInventoryRow[],
): Promise<NoteImpact> {
  const uriFor = inventoryUriLookup(inventory);
  const objects = await Promise.all(
    touchedObjects.map((touched) =>
      computeNoteObjectImpact(ports, touched, uriFor(touched)),
    ),
  );
  return { packagePrefixes: [...ports.prefixes], objects };
}
