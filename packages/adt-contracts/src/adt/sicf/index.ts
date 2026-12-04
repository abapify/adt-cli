/**
 * HTTP service backing direct SICF metadata snapshots.
 *
 * The official Eclipse HTTP object-type plugin does not publish a static
 * `adtResourceUriPath`. Callers must supply the collection href resolved and
 * validated from ADT discovery; this contract deliberately contains no guessed
 * collection or `/wbobj2` route.
 */

import { contract, http } from '../../base';
import { httpServiceContentData, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

export type HttpServiceResponse = InferTypedSchema<
  typeof httpServiceContentData
>;
export type HttpServicePayload = Extract<
  HttpServiceResponse,
  { abap: unknown }
>['abap'];

export interface HttpServiceReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

/** Bytecode evidence in com.sap.adt.conn.ucon.httpservices.http_3.62.1.jar. */
const contentType = 'application/vnd.sap.adt.uconn.http.v1+xml';

/** Build the object path from a validated collection and one object segment. */
export function sicfObjectPath(params: HttpServiceReadParams): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export const sicfContract = contract({
  get: (params: HttpServiceReadParams) =>
    http.get(sicfObjectPath(params), {
      responses: { 200: httpServiceContentData },
      headers: { Accept: contentType },
    }),
});

export type SicfContract = typeof sicfContract;
