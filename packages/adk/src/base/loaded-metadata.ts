/**
 * Typed contract for ADK models that retain the loaded ADT metadata document.
 *
 * Both model families implement this:
 * - the schema-driven `AdkObject` hierarchy (metadata below the XML wrapper
 *   key, same shape as `dataSync`), and
 * - the lightweight CDS/RAP source objects (`AdkCrudSourceObject`,
 *   `AdkCdsSourceObject`, `AdkDdlExtension`, `AdkServiceBinding`), whose
 *   envelope key differs per object type.
 *
 * Consumers such as transport source-manifest discovery rely on this single
 * accessor instead of reaching into per-family private state or guessing
 * envelope keys.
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
