/**
 * SET/GET Parameter (PARA) read contract.
 *
 * The official Eclipse PARA plugin does not publish a static
 * `adtResourceUriPath`. Callers must supply the collection href resolved and
 * validated from ADT discovery; this contract deliberately contains no guessed
 * `/sap/bc/adt/setgetparameters/parar` or `/wbobj` route.
 */

import { contract, http } from '../../base';
import { setgetparameters, type InferTypedSchema } from '../../schemas';
import {
  appendObjectNamePathSegment,
  trimTrailingPathSlashes,
} from '../object-path';

export type SetGetParameterResponse = InferTypedSchema<typeof setgetparameters>;

export interface SetGetParameterReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

const contentType = 'application/vnd.sap.adt.setgetparameters.v1+xml';

export { trimTrailingPathSlashes };

/** Build the object path from a validated collection and one object segment. */
export function setGetParameterObjectPath(
  params: SetGetParameterReadParams,
): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export const setgetparametersContract = contract({
  get: (params: SetGetParameterReadParams) =>
    http.get(setGetParameterObjectPath(params), {
      responses: { 200: setgetparameters },
      headers: { Accept: contentType },
    }),
});

export type SetgetparametersContract = typeof setgetparametersContract;
