/**
 * Typed contract for ADK models that retain the loaded ADT metadata document.
 *
 * Both model families implement this:
 * - the schema-driven `AdkObject` hierarchy (metadata below the XML wrapper
 *   key, same shape as `dataSync`), and
 * - the lightweight CDS/RAP source objects (`AdkCrudSourceObject`,
 *   `AdkCdsSourceObject`, `AdkDdlExtension`,
 *   `AdkScalarFunctionImplementation`, `AdkServiceBinding`), whose envelope
 *   key differs per object type.
 *
 * Consumers such as transport source-manifest discovery rely on this single
 * accessor instead of reaching into per-family private state or guessing
 * envelope keys.
 *
 * Constructor/factory preloading is deliberately narrower than arbitrary
 * deserialization input: lightweight hybrid models may populate this contract
 * only from validated family ADT metadata envelopes. Flat abapGit/AFF
 * projections can be useful deserialization evidence, but they are not loaded
 * ADT metadata and must not become a snapshot.
 */
export interface AdkLoadedMetadataProvider {
  /**
   * The inner ADT metadata document of the loaded object — the object
   * content below the XML envelope key, in the same shape as
   * `AdkObject.dataSync` — or `undefined` when the object has not been
   * loaded or the document carries no object content.
   */
  metadataSnapshot(): Record<string, unknown> | undefined;
}

/**
 * Narrow a loaded value to a metadata document with object content.
 * Empty objects are not usable metadata identities: treating them as loaded
 * metadata would misclassify a metadata-availability failure as a no-source
 * object shape.
 */
export function asLoadedMetadataDocument(
  value: unknown,
): Record<string, unknown> | undefined {
  if (value === null) {
    return undefined;
  }
  if (typeof value !== 'object') {
    return undefined;
  }
  if (Array.isArray(value)) {
    return undefined;
  }
  const document = value as Record<string, unknown>;
  return Object.keys(document).length > 0 ? document : undefined;
}

/** Structural type guard for {@link AdkLoadedMetadataProvider}. */
export function isAdkLoadedMetadataProvider(
  value: unknown,
): value is AdkLoadedMetadataProvider {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { metadataSnapshot?: unknown }).metadataSnapshot ===
      'function'
  );
}
