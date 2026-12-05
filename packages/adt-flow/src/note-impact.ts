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
import { summarizeSafeSapError } from './adt-client-adapter';
import {
  SAFE_IMPACT_ERROR_TEXT,
  type NoteImpactedCaller,
  type NoteImpact,
  type NoteObjectImpact,
  type NoteTouchedObject,
} from './schemas';
import { AdtFlowError, type FlowCheckoutDependencies } from './types';

/**
 * SAP calls issued concurrently by the impact analysis, matching the
 * manifest builder's default metadata concurrency.
 */
export const NOTE_IMPACT_CONCURRENCY = 4;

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

/**
 * Fail-open error text for one object's impact evidence. Only allowlisted
 * safe text is persisted: typed flow errors carry adapter-sanitized wording,
 * everything else is reduced to the adapter's safe SAP error summary or a
 * generic phrase — raw error messages never reach the descriptor.
 */
export function noteImpactErrorMessage(error: unknown): string {
  if (
    error instanceof AdtFlowError &&
    SAFE_IMPACT_ERROR_TEXT.test(error.message)
  ) {
    return error.message;
  }
  return summarizeSafeSapError(error) ?? 'Unrecognized SAP call failure';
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

/** Trimmed string, or undefined when absent or blank. */
function trimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** A typed caller from one usage reference, or undefined without a name. */
function impactedCallerFrom(
  reference: UsageReference,
): NoteImpactedCaller | undefined {
  const name = trimmed(reference.name);
  if (!name) return undefined;
  return {
    name,
    type: trimmed(reference.type),
    uri: trimmed(reference.uri),
    packageName: trimmed(reference.packageName),
    usageInformation: trimmed(reference.usageInformation),
  };
}

/** Filtered, size-bounded summary derived from one full usage result. */
interface CachedUsageSummary {
  callers: NoteImpactedCaller[];
  totalReferences: number;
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
  /**
   * One usageReferences call per resolved URI, shared across the whole run.
   * Only the size-bounded filtered summary is retained — the raw result is
   * never kept in memory.
   */
  usageCache: Map<string, Promise<CachedUsageSummary | { error: string }>>;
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

/**
 * Memoized per-URI usage summary; failures are cached as typed errors. The
 * fetch is deliberately uncapped so package filtering sees every raw
 * reference, and only the size-bounded filtered summary is retained — the
 * raw result becomes garbage-collectable right after derivation.
 */
function cachedUsageSummary(
  ports: NoteImpactPorts,
  resolvedUri: string,
): Promise<CachedUsageSummary | { error: string }> {
  let entry = ports.usageCache.get(resolvedUri);
  if (!entry) {
    entry = ports.findUsageReferences({ uri: resolvedUri }).then(
      (result): CachedUsageSummary => ({
        callers: noteImpactCallers(
          filterReferencesByPackagePrefixes(result.references, ports.prefixes),
        ),
        totalReferences: noteImpactTotalReferences(result),
      }),
      (error: unknown): { error: string } => ({
        error: noteImpactErrorMessage(error),
      }),
    );
    ports.usageCache.set(resolvedUri, entry);
  }
  return entry;
}

/**
 * Run the async worker over values with bounded concurrency, preserving
 * input order in the results.
 */
export async function mapBounded<T, R>(
  values: readonly T[],
  limit: number,
  worker: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(limit, values.length) },
    async () => {
      while (nextIndex < values.length) {
        const index = nextIndex;
        nextIndex += 1;
        const value = values[index];
        if (value !== undefined) results[index] = await worker(value);
      }
    },
  );
  await Promise.all(workers);
  return results;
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
  const identity = {
    pgmid: row.pgmid.trim().toUpperCase(),
    type: row.type.trim().toUpperCase(),
    name: row.name.trim().toUpperCase(),
  };
  // Rows with a blank identity part carry no addressable identity.
  if (Object.values(identity).some((part) => !part)) return undefined;
  return identity;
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
  const usage = await cachedUsageSummary(ports, resolvedUri);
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
    callers: usage.callers,
    totalReferences: usage.totalReferences,
  };
}

/**
 * Where-used impact for every touched object, computed with bounded SAP
 * concurrency and per-URI memoization. Callers pass the touched objects in
 * their persisted (sorted) order so the impact list stays deterministic.
 */
export async function computeNoteImpact(
  ports: NoteImpactPorts,
  touchedObjects: readonly NoteTouchedObject[],
  inventory: readonly ImpactInventoryRow[],
): Promise<NoteImpact> {
  const uriFor = inventoryUriLookup(inventory);
  const objects = await mapBounded(
    touchedObjects,
    NOTE_IMPACT_CONCURRENCY,
    (touched) => computeNoteObjectImpact(ports, touched, uriFor(touched)),
  );
  return { packagePrefixes: [...ports.prefixes], objects };
}
