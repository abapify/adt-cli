import type { KtdDocumentPayload } from '../../../base/adt';
import { KtdDocument } from '../../../base/kinds';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

/**
 * One structural element row of a knowledge transfer document.
 *
 * Only the identity/navigation evidence the repository model needs is
 * represented; the base64 long-text payload stays on the wire document.
 */
export interface KtdDocumentElementRow {
  id?: string;
  parent?: string;
  displayName?: string;
  shortText?: string;
  objectReference?: { uri?: string; type?: string; name?: string };
}

/** One instruction row of a knowledge transfer document. */
export interface KtdDocumentInstructionRow {
  instructionId?: string;
  instructionText?: string;
}

/**
 * Stable repository metadata for a knowledge transfer document (SKTD).
 *
 * Only metadata evidenced by the ADT response is represented. The document
 * body (base64 element texts) is not part of this repository model — SKTD is
 * metadata-only for serialization purposes.
 */
export interface KtdDocumentData {
  name: string;
  type: string;
  description?: string;
  language: string;
  masterLanguage: string;
  responsible?: string;
  masterSystem?: string;
  abapLanguageVersion?: string;
  /** Core ADT metadata preserved so the inherited base getters expose them. */
  version?: string;
  changedBy?: string;
  changedAt?: string;
  createdBy?: string;
  createdAt?: string;
  packageRef: { name: string };
  refObject?: {
    uri?: string;
    type?: string;
    name?: string;
    description?: string;
  };
  containerRef?: {
    uri?: string;
    type?: string;
    name?: string;
    description?: string;
  };
  elements?: KtdDocumentElementRow[];
  instructions?: KtdDocumentInstructionRow[];
  links?: unknown[];
}

type KtdDocumentWire = KtdDocumentPayload;

interface KtdDocumentEvidence {
  object: KtdDocumentWire;
  expectedName: string;
}

function compactDefined<T extends object>(values: T): Partial<T> {
  const entries = Object.entries(values).filter(
    ([, value]) => value !== undefined,
  );
  return Object.fromEntries(entries) as Partial<T>;
}

function isPresent(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function objectReferenceRow(
  value: unknown,
):
  | { uri?: string; type?: string; name?: string; description?: string }
  | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  return compactDefined({
    uri: isPresent(record['uri']) ? (record['uri'] as string) : undefined,
    type: isPresent(record['type']) ? (record['type'] as string) : undefined,
    name: isPresent(record['name']) ? (record['name'] as string) : undefined,
    description: isPresent(record['description'])
      ? (record['description'] as string)
      : undefined,
  });
}

function toElementRow(
  element: KtdDocumentWire['element'][number],
): KtdDocumentElementRow {
  const shortText = asRecord(element.shortText);
  const reference = objectReferenceRow(element.objectReference);
  return {
    ...(isPresent(element.id) ? { id: element.id } : {}),
    ...(isPresent(element.parent) ? { parent: element.parent } : {}),
    ...(isPresent(element.displayName)
      ? { displayName: element.displayName }
      : {}),
    ...(shortText && isPresent(shortText['text'])
      ? { shortText: shortText['text'] as string }
      : {}),
    ...(reference
      ? {
          objectReference:
            reference as KtdDocumentElementRow['objectReference'],
        }
      : {}),
  };
}

function elementRows(wire: KtdDocumentWire): KtdDocumentElementRow[] {
  return (wire.element ?? []).map(toElementRow);
}

function instructionRows(wire: KtdDocumentWire): KtdDocumentInstructionRow[] {
  return (wire.instruction ?? []).map((instruction) => ({
    ...(isPresent(instruction.instructionId)
      ? { instructionId: instruction.instructionId }
      : {}),
    ...(isPresent(instruction.instructionText)
      ? { instructionText: instruction.instructionText }
      : {}),
  }));
}

function hasValidKtdDocumentMetadata(input: KtdDocumentEvidence): boolean {
  const { object, expectedName } = input;
  return [
    () => object.name?.toUpperCase() === expectedName.toUpperCase(),
    () => object.type?.split('/')[0] === 'SKTD',
    () => isPresent(object.language),
    () => isPresent(object.masterLanguage),
    () => isPresent(object.packageRef?.name),
  ].every((isValid) => isValid());
}

function toKtdDocumentData(input: KtdDocumentEvidence): KtdDocumentData {
  const { object, expectedName } = input;
  if (!hasValidKtdDocumentMetadata(input)) {
    throw new Error(
      'ADT knowledge transfer document returned incomplete or mismatched metadata',
    );
  }

  const refObject = objectReferenceRow(object.refObject);
  const elements = elementRows(object);
  const instructions = instructionRows(object);
  const optionalMetadata = compactDefined({
    description: object.description,
    responsible: object.responsible,
    masterSystem: object.masterSystem,
    abapLanguageVersion: object.abapLanguageVersion,
    version: object.version,
    changedBy: object.changedBy,
    changedAt: object.changedAt,
    createdBy: object.createdBy,
    createdAt: object.createdAt,
    containerRef: objectReferenceRow(object.containerRef),
    refObject: refObject as KtdDocumentData['refObject'],
    elements: elements.length > 0 ? elements : undefined,
    instructions: instructions.length > 0 ? instructions : undefined,
    links: object.link,
  });

  return {
    name: expectedName.toUpperCase(),
    type: object.type,
    language: object.language ?? '',
    masterLanguage: object.masterLanguage ?? '',
    packageRef: { name: object.packageRef?.name ?? '' },
    ...optionalMetadata,
  };
}

/** Read-only ADK model for knowledge transfer documents (SKTD). */
export class AdkKtdDocument extends AdkReadOnlyDiscoveryObject<
  typeof KtdDocument,
  KtdDocumentData
> {
  static readonly kind = KtdDocument;
  readonly kind = AdkKtdDocument.kind;

  protected readonly objectTypeLabel = 'Knowledge transfer document';

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.ktdDocuments.get(this.name);
    if (!('docu' in result.response)) {
      throw new Error(
        'ADT knowledge transfer document response has no docu root',
      );
    }
    const data = toKtdDocumentData({
      object: result.response.docu,
      expectedName: this.name,
    });
    this.setData(data);
    this.markObjectUriResolved(result.objectUri);
    return this;
  }

  /** Reference object the document documents, with its ADT URI evidence. */
  get refObject(): KtdDocumentData['refObject'] {
    return this.dataSync.refObject;
  }

  /** ADT URI of the reference object (`refObject?.uri`). */
  get refObjectUri(): string | undefined {
    return this.dataSync.refObject?.uri;
  }

  /** Reference object description (`refObject?.description`). */
  get refObjectDescription(): string | undefined {
    return this.dataSync.refObject?.description;
  }

  /** Structural element rows of the loaded document. */
  get elements(): KtdDocumentElementRow[] {
    return this.dataSync.elements ?? [];
  }

  /** Instruction rows of the loaded document. */
  get instructions(): KtdDocumentInstructionRow[] {
    return this.dataSync.instructions ?? [];
  }
}

registerObjectType('SKTD', KtdDocument, AdkKtdDocument);
