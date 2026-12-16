import { activeAdtAbortSignal } from '@abapify/adt-client';
import type {
  DmeeXmlTreeContent,
  DmeeXmlTreeContentResponse,
} from '../../../base/adt';
import type { AdkContext } from '../../../base/context';
import { DmeeTree } from '../../../base/kinds';
import type { AdkMainObjectData } from '../../../base/model';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

/** Parsed identity of an `R3TR/DMEE` object name. */
export interface ParsedDmeeObjectName {
  treeType: string;
  treeId: string;
}

/** OData download key for one format tree — passed as one object so
 * internal helpers never sprawl across positional string parameters. */
export type DmeeTreeKey = ParsedDmeeObjectName;

const TREE_TYPE_PATTERN = /^[A-Z0-9_]{4}$/;

/**
 * Parse a DMEE object name into its OData tree type / tree id pair.
 *
 * The first four characters are the tree type (e.g. `PAYM`); the remainder,
 * trimmed, is the tree id. Names shorter than five characters, a malformed
 * tree type, or a blank/overlong tree id have no OData identity and return
 * `undefined` so callers fail closed.
 */
export function parseDmeeObjectName(
  rawName: string,
): ParsedDmeeObjectName | undefined {
  const normalized = rawName.trim().toUpperCase();
  if (normalized.length < 5) return undefined;
  const treeType = normalized.slice(0, 4);
  if (!TREE_TYPE_PATTERN.test(treeType)) return undefined;
  const treeId = normalized.slice(4).trim();
  if (treeId.length === 0 || treeId.length > 30) return undefined;
  return { treeType, treeId };
}

/** Stable repository snapshot for a DMEE format tree. */
export interface DmeeTreeData extends AdkMainObjectData {
  type: 'DMEE';
  treeType: string;
  treeId: string;
  /** Raw single-line XML document returned by the OData download. */
  xmlContent: string;
}

interface DmeeLoadErrorDetail {
  code: string;
  message: string;
}

function dmeeLoadError(detail: DmeeLoadErrorDetail): Error {
  const error = new Error(detail.message) as Error & { code?: string };
  error.code = detail.code;
  return error;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Trimmed non-empty string evidence from an untyped wire value. */
function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Normalized quick-search hit records from a search response payload. */
function searchRefs(result: unknown): Record<string, unknown>[] {
  const root = asRecord(result);
  if (!root) return [];
  const container =
    asRecord(root['objectReferences']) ?? asRecord(root['mainObject']);
  const raw = container?.['objectReference'] ?? root['objectReference'];
  return (Array.isArray(raw) ? raw : [raw])
    .map(asRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item));
}

interface DmeeSearchEvidence {
  packageName?: string;
  objectUri?: string;
}

/** Canonical object name reconstructed from its tree-type / tree-id key. */
function searchNameOf(key: DmeeTreeKey): string {
  return `${key.treeType}${key.treeId}`;
}

/** Whether a search hit names this DMEE tree (type evidence must agree). */
function isDmeeSearchHit(
  ref: Record<string, unknown>,
  key: DmeeTreeKey,
): boolean {
  if (stringField(ref['name'])?.toUpperCase() !== searchNameOf(key)) {
    return false;
  }
  const refType = stringField(ref['type']);
  return !refType || refType.toUpperCase() === 'DMEE';
}

function containerPackageName(
  ref: Record<string, unknown>,
): string | undefined {
  const containerRef = asRecord(ref['containerRef']);
  return containerRef ? stringField(containerRef['name']) : undefined;
}

function searchEvidenceOf(hit: Record<string, unknown>): DmeeSearchEvidence {
  const packageName =
    stringField(hit['packageName']) ?? containerPackageName(hit);
  const objectUri = stringField(hit['uri']);
  return {
    ...(packageName ? { packageName } : {}),
    ...(objectUri ? { objectUri } : {}),
  };
}

function evidenceFromSearchResult(
  result: unknown,
  key: DmeeTreeKey,
): DmeeSearchEvidence {
  const hit = searchRefs(result).find((ref) => isDmeeSearchHit(ref, key));
  return hit ? searchEvidenceOf(hit) : {};
}

/** Whether a thrown value is (or wraps, via `cause`) an abort. */
function causeChainHasAbortError(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 8; depth++) {
    const record = asRecord(current);
    if (!record || visited.has(current)) return false;
    visited.add(current);
    if (record['name'] === 'AbortError') return true;
    current = record['cause'];
  }
  return false;
}

/** Caller cancellation: the active ADT abort signal fired, or the search
 * failure itself is an `AbortError` (possibly wrapped as a cause). */
function isCancellation(error: unknown): boolean {
  return (
    activeAdtAbortSignal()?.aborted === true || causeChainHasAbortError(error)
  );
}

/**
 * Best-effort package / URI evidence from repository quick search.
 *
 * The OData download carries no package, so package assignment is only
 * claimed when a search hit for the exact DMEE name evidences it. Ordinary
 * search failures are absence of evidence, never a load failure — but
 * caller cancellation (an aborted signal or an `AbortError` failure) is
 * rethrown so `load()` never fulfills a cancelled snapshot.
 */
async function dmeeSearchEvidence(
  ctx: AdkContext,
  key: DmeeTreeKey,
): Promise<DmeeSearchEvidence> {
  let result: unknown;
  try {
    result =
      await ctx.client.adt.repository.informationsystem.search.quickSearch({
        query: searchNameOf(key),
        maxResults: 10,
      });
  } catch (error) {
    if (isCancellation(error)) throw error;
    return {};
  }
  return evidenceFromSearchResult(result, key);
}

/** OData function-import URL — the actual resource behind this snapshot. */
function buildDmeeUri(key: DmeeTreeKey): string {
  const treeId = encodeURIComponent(key.treeId.replaceAll("'", "''"));
  const treeType = encodeURIComponent(key.treeType.replaceAll("'", "''"));
  return (
    `/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent` +
    `?HierarchyTree='${treeId}'&HierarchyTreeType='${treeType}'&$format=json`
  );
}

function mismatchedValue(value: string | undefined, expected: string): boolean {
  return (
    value !== undefined && value.trim().toUpperCase() !== expected.toUpperCase()
  );
}

function validateTreeIdentity(
  entity: DmeeXmlTreeContent | undefined,
  key: DmeeTreeKey,
): void {
  if (!entity) return;
  const mismatched =
    mismatchedValue(entity.HierarchyTree, key.treeId) ||
    mismatchedValue(entity.HierarchyTreeType, key.treeType);
  if (mismatched) {
    throw dmeeLoadError({
      code: 'DMEE_TREE_INVALID',
      message: `DMEE format tree response does not describe the requested tree '${searchNameOf(key)}'.`,
    });
  }
}

function entityErrorDetail(entity: DmeeXmlTreeContent | undefined): string {
  const message = entity?.Message?.trim();
  return message ? `: ${message}` : '';
}

/**
 * Prove the OData entity carries a usable tree document and return its raw
 * XML. An `E` message type or blank content is a typed not-found.
 */
function assertDmeeEntityValid(
  entity: DmeeXmlTreeContent | undefined,
  key: DmeeTreeKey,
): string {
  const xmlContent = entity?.XMLContent;
  if (
    entity?.MessageType?.trim().toUpperCase() === 'E' ||
    !xmlContent?.trim()
  ) {
    throw dmeeLoadError({
      code: 'DMEE_TREE_NOT_FOUND',
      message: `DMEE format tree '${searchNameOf(key)}' could not be loaded${entityErrorDetail(entity)}`,
    });
  }
  return xmlContent;
}

function requireDmeeKey(name: string): DmeeTreeKey {
  const key = parseDmeeObjectName(name);
  if (!key) {
    throw dmeeLoadError({
      code: 'DMEE_OBJECT_NAME_INVALID',
      message: `DMEE object name '${name}' does not split into a four-character tree type and a tree id.`,
    });
  }
  return key;
}

function packageRefOf(
  evidence: DmeeSearchEvidence,
): { packageRef: { name: string } } | Record<string, never> {
  return evidence.packageName
    ? { packageRef: { name: evidence.packageName } }
    : {};
}

/**
 * Read-only ADK model for DMEE format trees.
 *
 * DMEE has no `/sap/bc/adt/*` endpoint; the active XML is downloaded from
 * the standard `MANAGE_OUTGOING_FORMAT_SRV` OData service. The model is a
 * snapshot only — there is no safe write/save mutation in this slice.
 */
export class AdkDmeeTree extends AdkReadOnlyDiscoveryObject<
  typeof DmeeTree,
  DmeeTreeData
> {
  static readonly kind = DmeeTree;
  readonly kind = AdkDmeeTree.kind;

  protected readonly objectTypeLabel = 'DMEE format tree';

  constructor(ctx: AdkContext, dataOrName: string | Record<string, unknown>) {
    super(ctx, dataOrName);
  }

  override async load(): Promise<this> {
    const key = requireDmeeKey(this.name);
    const response = (await this.ctx.client.adt.dmee.getXmlTreeContent(
      key.treeType,
      key.treeId,
    )) as DmeeXmlTreeContentResponse;
    const entity = response.d;
    const xmlContent = assertDmeeEntityValid(entity, key);
    validateTreeIdentity(entity, key);
    const evidence = await dmeeSearchEvidence(this.ctx, key);
    this.setData({
      name: searchNameOf(key),
      type: 'DMEE',
      treeType: key.treeType,
      treeId: key.treeId,
      xmlContent,
      ...packageRefOf(evidence),
    });
    this.markObjectUriResolved(evidence.objectUri ?? buildDmeeUri(key));
    return this;
  }
}

registerObjectType('DMEE', DmeeTree, AdkDmeeTree);
