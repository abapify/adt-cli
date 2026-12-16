import type { DmeeXmlTreeContentResponse } from '../../../base/adt';
import type { AdkMainObjectData } from '../../../base/model';
import type { AdkContext } from '../../../base/context';
import { DmeeTree } from '../../../base/kinds';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

/** Parsed identity of an `R3TR/DMEE` object name. */
export interface ParsedDmeeObjectName {
  treeType: string;
  treeId: string;
}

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

function dmeeLoadError(code: string, message: string): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = code;
  return error;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function textField(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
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

/**
 * Best-effort package / URI evidence from repository quick search.
 *
 * The OData download carries no package, so package assignment is only
 * claimed when a search hit for the exact DMEE name evidences it. Search
 * failures are absence of evidence, never a load failure.
 */
async function dmeeSearchEvidence(
  ctx: AdkContext,
  name: string,
): Promise<DmeeSearchEvidence> {
  try {
    const result: unknown =
      await ctx.client.adt.repository.informationsystem.search.quickSearch({
        query: name,
        maxResults: 10,
      });
    const target = name.trim().toUpperCase();
    const hit = searchRefs(result).find((ref) => {
      if (textField(ref, 'name')?.toUpperCase() !== target) return false;
      const refType = textField(ref, 'type');
      return !refType || refType.toUpperCase() === 'DMEE';
    });
    if (!hit) return {};
    const containerRef = asRecord(hit['containerRef']);
    const packageName =
      textField(hit, 'packageName') ??
      (containerRef ? textField(containerRef, 'name') : undefined);
    const objectUri = textField(hit, 'uri');
    return {
      ...(packageName ? { packageName } : {}),
      ...(objectUri ? { objectUri } : {}),
    };
  } catch {
    return {};
  }
}

/** OData function-import URL — the actual resource behind this snapshot. */
function dmeeObjectUri(treeType: string, treeId: string): string {
  const query = new URLSearchParams({
    HierarchyTree: `'${treeId.replaceAll("'", "''")}'`,
    HierarchyTreeType: `'${treeType.replaceAll("'", "''")}'`,
    $format: 'json',
  });
  return `/sap/opu/odata/sap/MANAGE_OUTGOING_FORMAT_SRV/GetXMLTreeContent?${query}`;
}

function identityMismatch(
  value: string | undefined,
  expected: string,
): boolean {
  return (
    value !== undefined && value.trim().toUpperCase() !== expected.toUpperCase()
  );
}

function validateIdentity(
  entity: { HierarchyTree?: string; HierarchyTreeType?: string },
  parsed: ParsedDmeeObjectName,
  name: string,
): void {
  const mismatched =
    identityMismatch(entity.HierarchyTree, parsed.treeId) ||
    identityMismatch(entity.HierarchyTreeType, parsed.treeType);
  if (mismatched) {
    throw dmeeLoadError(
      'DMEE_TREE_INVALID',
      `DMEE format tree response does not describe the requested tree '${name}'.`,
    );
  }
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
    const parsed = parseDmeeObjectName(this.name);
    if (!parsed) {
      throw dmeeLoadError(
        'DMEE_OBJECT_NAME_INVALID',
        `DMEE object name '${this.name}' does not split into a four-character tree type and a tree id.`,
      );
    }
    const response = (await this.ctx.client.adt.dmee.getXmlTreeContent(
      parsed.treeType,
      parsed.treeId,
    )) as DmeeXmlTreeContentResponse;
    const entity = response?.d;
    if (
      entity?.MessageType?.trim().toUpperCase() === 'E' ||
      !entity?.XMLContent?.trim()
    ) {
      const detail = entity?.Message?.trim()
        ? `: ${entity.Message.trim()}`
        : '';
      throw dmeeLoadError(
        'DMEE_TREE_NOT_FOUND',
        `DMEE format tree '${this.name}' could not be loaded${detail}`,
      );
    }
    validateIdentity(entity, parsed, this.name);
    const evidence = await dmeeSearchEvidence(this.ctx, this.name);
    this.setData({
      name: this.name.trim().toUpperCase(),
      type: 'DMEE',
      treeType: parsed.treeType,
      treeId: parsed.treeId,
      xmlContent: entity.XMLContent ?? '',
      ...(evidence.packageName
        ? { packageRef: { name: evidence.packageName } }
        : {}),
    });
    this.markObjectUriResolved(
      evidence.objectUri ?? dmeeObjectUri(parsed.treeType, parsed.treeId),
    );
    return this;
  }
}

registerObjectType('DMEE', DmeeTree, AdkDmeeTree);
