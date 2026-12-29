/**
 * The TABL subtype implied by a DDIC URI collection. Shared by the transport
 * manifest resolution and the repository dedupe so both read one mapping:
 * tables → `TABL/DT`, structures → `TABL/DS`; the technical-settings
 * collection implies none.
 */

/** The TABL subtype implied by a DDIC URI collection: tables → `TABL/DT`,
 * structures → `TABL/DS`; the technical-settings collection implies none. */
export function ddicUriSubtype(
  uriPath: string,
): 'TABL/DT' | 'TABL/DS' | undefined {
  if (uriPath.startsWith('/sap/bc/adt/ddic/tables/')) return 'TABL/DT';
  if (uriPath.startsWith('/sap/bc/adt/ddic/structures/')) return 'TABL/DS';
  return undefined;
}
