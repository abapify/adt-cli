/**
 * ADT BAdI / Enhancement Implementation (ENHO) Contract
 *
 * Endpoints:
 *   /sap/bc/adt/enhancements/enhoxhh/{name}
 *   /sap/bc/adt/enhancements/enhoxhh/{name}/source/main
 *
 * Object type: ENHO/XHH   (enhancement implementation, BAdI container)
 * Content-Type: application/vnd.sap.adt.enh.enhoxhh.v1+xml
 *
 * SAP wraps the enhancement implementation in an
 * `enh:enhancementImplementation` element extending
 * `adtcore:AdtMainObject`. The BAdI implementations themselves live
 * inside the text payload served via `source/main`.
 *
 * The full XSD at `packages/adt-schemas/.xsd/sap/enhancements.xsd`
 * models the heavyweight emf tree (sourceCodePlugin, BAdI entries,
 * etc.). For CLI / MCP use we only need the AdtMainObject envelope —
 * same pattern as bdef's `blueSource` wrapper.
 *
 * sapcli reference: `sap/cli/badi.py`. In sapcli, `sap badi` lists the
 * BAdIs carried by a given Enhancement Implementation name (`-i` flag).
 */

import { contract, http } from '../../base';
import { crud } from '../../helpers/crud';
import { badi as badiSchema, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

/** BAdI (ENHO) GET response shape. */
export type BadiResponse = InferTypedSchema<typeof badiSchema>;

const enhoxhhWriteContentType = 'application/vnd.sap.adt.enh.enhoxhh.v1+xml';

const enhoxhhReadAccept =
  'application/vnd.sap.adt.enh.enhoxhh.v3+xml, application/vnd.sap.adt.enh.enhoxhh.v2+xml, application/vnd.sap.adt.enh.enhoxhh.v1+xml';

/**
 * /sap/bc/adt/enhancements/enhoxhh
 *
 * CRUD + lock/unlock + source/main (`/source/main` text body).
 */
export const enhoxhhContract = crud({
  basePath: '/sap/bc/adt/enhancements/enhoxhh',
  schema: badiSchema,
  contentType: enhoxhhWriteContentType,
  accept: enhoxhhReadAccept,
  writeAccept: enhoxhhWriteContentType,
  sources: ['main'] as const,
});

/** Type alias for the BAdI/ENHO contract */
export type EnhoxhhContract = typeof enhoxhhContract;

/** Parameters for the discovery-mediated ENHO/XHH read contract. */
export interface EnhancementImplementationReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

/** Build the object path from a validated collection and one object segment. */
export function enhancementImplementationObjectPath(
  params: EnhancementImplementationReadParams,
): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

/**
 * Discovery-mediated read-only ENHO/XHH contract.
 *
 * The Eclipse plugin evidence publishes the Atom discovery category, not the
 * platform `wbobj2` path as a public REST route. Callers must therefore supply
 * the exact-category collection href resolved and validated from discovery.
 * This contract intentionally has no write methods; the legacy static CRUD
 * contract above remains the separate pre-existing write surface.
 */
export const enhoxhhDiscoveryContract = contract({
  get: (params: EnhancementImplementationReadParams) =>
    http.get(enhancementImplementationObjectPath(params), {
      responses: { 200: badiSchema },
      headers: { Accept: enhoxhhReadAccept },
    }),
});

export type EnhoxhhDiscoveryContract = typeof enhoxhhDiscoveryContract;
