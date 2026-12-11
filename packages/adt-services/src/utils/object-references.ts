export interface AdtObjectReference {
  name?: string;
  type?: string;
  uri?: string;
  description?: string;
  packageName?: string;
}

type ObjectReferenceEnvelope = Record<string, unknown>;
type EnvelopeReader = (envelope: ObjectReferenceEnvelope) => unknown;

const MISSING = Symbol('missing-object-reference-envelope');

function readDirectObjectReference(envelope: ObjectReferenceEnvelope): unknown {
  if (!('objectReference' in envelope)) return MISSING;
  return envelope.objectReference;
}

function readNestedObjectReference(envelope: ObjectReferenceEnvelope): unknown {
  const objectReferences = envelope.objectReferences;
  if (!objectReferences) return MISSING;
  return (objectReferences as { objectReference?: unknown }).objectReference;
}

function readMainObjectReference(envelope: ObjectReferenceEnvelope): unknown {
  const mainObject = envelope.mainObject;
  if (!mainObject) return MISSING;
  return (mainObject as { objectReference?: unknown }).objectReference;
}

const ENVELOPE_READERS: EnvelopeReader[] = [
  readDirectObjectReference,
  readNestedObjectReference,
  readMainObjectReference,
];

function asObjectReferenceArray(rawObjects: unknown): AdtObjectReference[] {
  if (!rawObjects) return [];
  const references = Array.isArray(rawObjects) ? rawObjects : [rawObjects];
  return references as AdtObjectReference[];
}

/**
 * Extract object references from the known ADT search response envelopes.
 *
 * ADT responses may expose references directly as `objectReference`, nested in
 * `objectReferences.objectReference`, or nested in `mainObject.objectReference`.
 */
export function extractAdtObjectReferences(
  results: unknown,
): AdtObjectReference[] {
  if (typeof results !== 'object' || results === null) return [];
  const envelope = results as ObjectReferenceEnvelope;

  for (const readEnvelope of ENVELOPE_READERS) {
    const rawObjects = readEnvelope(envelope);
    if (rawObjects !== MISSING) return asObjectReferenceArray(rawObjects);
  }

  return [];
}
