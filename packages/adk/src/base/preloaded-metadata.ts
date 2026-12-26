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
export function preloadedAdtMetadataEnvelope(
  candidate: Record<string, unknown>,
  acceptedEnvelopeKeys: readonly string[],
  options?: { acceptedTypes?: readonly string[] },
): PreloadedAdtMetadataEnvelope | undefined {
  const matches: PreloadedAdtMetadataEnvelope[] = [];
  for (const envelopeKey of new Set(acceptedEnvelopeKeys)) {
    const value = candidate[envelopeKey];
    if (isPlainRecord(value)) {
      matches.push({ envelopeKey, document: value });
    }
  }

  if (matches.length === 0) return undefined;
  if (matches.length > 1) {
    throw new Error(
      `ambiguous preloaded ADT metadata envelopes: ${matches
        .map((match) => match.envelopeKey)
        .join(', ')}`,
    );
  }

  const [match] = matches;
  const document = asLoadedMetadataDocument(match.document);
  if (!document) {
    throw new Error(
      `preloaded ADT metadata envelope '${match.envelopeKey}' is empty`,
    );
  }

  const documentName = presentText(document['name']);
  const documentType = presentText(document['type']);
  if (!documentName || !documentType) {
    throw new Error(
      `preloaded ADT metadata envelope '${match.envelopeKey}' is missing required adtcore name/type evidence`,
    );
  }

  if (
    options?.acceptedTypes !== undefined &&
    options.acceptedTypes.length > 0 &&
    !options.acceptedTypes.includes(documentType)
  ) {
    throw new Error(
      `mismatched preloaded ADT metadata type '${documentType}' for envelope '${match.envelopeKey}'`,
    );
  }

  const outerName = presentText(candidate['name']);
  if (
    outerName !== undefined &&
    outerName.toUpperCase() !== documentName.toUpperCase()
  ) {
    throw new Error(
      `mismatched preloaded ADT metadata object names: constructor input '${outerName}', envelope '${documentName}'`,
    );
  }

  return { ...match, document };
}
