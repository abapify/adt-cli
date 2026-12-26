import { asLoadedMetadataDocument } from './loaded-metadata';

/**
 * A validated preloaded ADT metadata envelope. Lightweight hybrid models use
 * this shape to distinguish an ADT metadata document returned by a metadata
 * GET from flat abapGit/AFF deserialization projections.
 */
export interface PreloadedAdtMetadataEnvelope {
  readonly envelopeKey: string;
  readonly document: Record<string, unknown>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function presentText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : undefined;
}

/** Constructor identity derivation: blank outer names are absent, not authoritative. */
export function preloadedObjectName(
  candidate: Record<string, unknown>,
  document: Record<string, unknown> | undefined,
): string {
  return (
    presentText(candidate['name']) ?? presentText(document?.['name']) ?? ''
  );
}

/**
 * Extract the single validated ADT metadata envelope from constructor/factory
 * input, or return `undefined` when the input is a flat deserialization
 * projection.
 *
 * Validation is deliberately structural and conservative:
 * - exactly one accepted envelope key may carry a plain-object document;
 * - the document must be non-empty and carry the schema-required core
 *   `name` and `type` evidence shared by `adtcore:AdtObject`;
 * - when a model supplies evidence-backed accepted ADT types, the document
 *   type must match one of them exactly;
 * - a top-level constructor name, when present, must agree with the document
 *   name.
 *
 * Scalar values under an envelope-like key are not metadata evidence. In
 * particular DDLS deserialization input may carry source text in a flat
 * `source` field, while `ddl:source` is also one of its ADT envelope root
 * spellings. Such flat input is intentionally outside the loaded-metadata
 * contract rather than being reinterpreted as an ADT envelope.
 */
function envelopeMatches(
  candidate: Record<string, unknown>,
  acceptedEnvelopeKeys: readonly string[],
): PreloadedAdtMetadataEnvelope[] {
  const entries = new Map(Object.entries(candidate));
  return [...new Set(acceptedEnvelopeKeys)].flatMap((envelopeKey) => {
    const value = entries.get(envelopeKey);
    return isPlainRecord(value) ? [{ envelopeKey, document: value }] : [];
  });
}

function singleEnvelopeMatch(
  matches: readonly PreloadedAdtMetadataEnvelope[],
): PreloadedAdtMetadataEnvelope | undefined {
  if (matches.length === 0) return undefined;
  if (matches.length === 1) return matches[0];
  throw new Error(
    `ambiguous preloaded ADT metadata envelopes: ${matches
      .map((match) => match.envelopeKey)
      .join(', ')}`,
  );
}

function nonEmptyDocument(
  match: PreloadedAdtMetadataEnvelope,
): Record<string, unknown> {
  const document = asLoadedMetadataDocument(match.document);
  if (document) return document;
  throw new Error(
    `preloaded ADT metadata envelope '${match.envelopeKey}' is empty`,
  );
}

function coreEvidence(
  match: PreloadedAdtMetadataEnvelope,
  document: Record<string, unknown>,
): { name: string; type: string } {
  const name = presentText(document['name']);
  const type = presentText(document['type']);
  if (name && type) return { name, type };
  throw new Error(
    `preloaded ADT metadata envelope '${match.envelopeKey}' is missing required adtcore name/type evidence`,
  );
}

function assertAcceptedType(
  match: PreloadedAdtMetadataEnvelope,
  documentType: string,
  acceptedTypes: readonly string[] | undefined,
): void {
  if (!acceptedTypes?.length || acceptedTypes.includes(documentType)) return;
  throw new Error(
    `mismatched preloaded ADT metadata type '${documentType}' for envelope '${match.envelopeKey}'`,
  );
}

function sameObjectName(left: string, right: string): boolean {
  return left.toUpperCase() === right.toUpperCase();
}

function assertMatchingOuterName(
  candidate: Record<string, unknown>,
  documentName: string,
): void {
  const outerName = presentText(candidate['name']);
  if (!outerName || sameObjectName(outerName, documentName)) return;
  throw new Error(
    `mismatched preloaded ADT metadata object names: constructor input '${outerName}', envelope '${documentName}'`,
  );
}

export function preloadedAdtMetadataEnvelope(
  candidate: Record<string, unknown>,
  acceptedEnvelopeKeys: readonly string[],
  options?: { acceptedTypes?: readonly string[] },
): PreloadedAdtMetadataEnvelope | undefined {
  const match = singleEnvelopeMatch(
    envelopeMatches(candidate, acceptedEnvelopeKeys),
  );
  if (!match) return undefined;

  const document = nonEmptyDocument(match);
  const evidence = coreEvidence(match, document);
  assertAcceptedType(match, evidence.type, options?.acceptedTypes);
  assertMatchingOuterName(candidate, evidence.name);

  return { ...match, document };
}
