/**
 * Knowledge Transfer Document (SKTD) read contract.
 *
 * The official Eclipse KTD plugin does not publish a static
 * `adtResourceUriPath`. Callers must supply the collection href resolved and
 * validated from ADT discovery; this contract deliberately contains no
 * guessed collection or `/wbobj` route.
 */

import { contract, http } from '../../base';
import { ktdObject, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

export type KtdDocumentResponse = InferTypedSchema<typeof ktdObject>;
export type KtdDocumentPayload = Extract<
  KtdDocumentResponse,
  { docu: unknown }
>['docu'];

export interface KtdDocumentReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

/**
 * Bytecode evidence in the KTD ADT plugin resource filter, with the generic
 * XML fallback appended: SKTD v2 first, v1 at lower preference.
 */
const contentType =
  'application/vnd.sap.adt.sktdv2+xml, application/vnd.sap.adt.sktd+xml;q=0.9, application/xml;q=0.8';

/** Build the object path from a validated collection and one object segment. */
export function ktdObjectPath(params: KtdDocumentReadParams): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export const ktdContract = contract({
  get: (params: KtdDocumentReadParams) =>
    http.get(ktdObjectPath(params), {
      responses: { 200: ktdObject },
      headers: { Accept: contentType },
    }),
});

export type KtdContract = typeof ktdContract;
