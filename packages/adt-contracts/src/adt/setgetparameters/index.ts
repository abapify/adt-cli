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

export type SetGetParameterResponse = InferTypedSchema<typeof setgetparameters>;

export interface SetGetParameterReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

const contentType = 'application/vnd.sap.adt.setgetparameters.v1+xml';

/** Trim trailing slashes without a scanner-hostile regular expression. */
export function trimTrailingPathSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return path.slice(0, end);
}

/** Build the object path from a validated collection and one object segment. */
export function setGetParameterObjectPath(
  params: SetGetParameterReadParams,
): string {
  const collectionUri = trimTrailingPathSlashes(params.collectionUri);
  const objectName = encodeURIComponent(params.name.toLowerCase());
  return `${collectionUri}/${objectName}`;
}

export const setgetparametersContract = contract({
  get: (params: SetGetParameterReadParams) =>
    http.get(setGetParameterObjectPath(params), {
      responses: { 200: setgetparameters },
      headers: { Accept: contentType },
    }),
});

export type SetgetparametersContract = typeof setgetparametersContract;
