/**
 * Authorization default (SUSH) read contract.
 *
 * The official Eclipse SUSH plugin declares no static `adtResourceUriPath`
 * (only the platform-resource `wbobj/aps/iam/sush` mapping). Callers must
 * supply the collection href resolved and validated from ADT discovery; this
 * contract deliberately contains no guessed collection or `/wbobj` route.
 */

import { contract, http } from '../../base';
import { authDefault, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

export type AuthorizationDefaultResponse = InferTypedSchema<typeof authDefault>;
export type AuthorizationDefaultPayload = Extract<
  AuthorizationDefaultResponse,
  { sush: unknown }
>['sush'];

export interface AuthorizationDefaultReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

/**
 * Bytecode evidence in com.sap.adt.blues.core BlueRestResourceFilter
 * (`getPropertiesContentTypes`), with the generic XML fallback appended.
 */
const contentType = 'application/vnd.sap.adt.blues.v1+xml, application/xml';

/** Build the object path from a validated collection and one object segment. */
export function sushObjectPath(params: AuthorizationDefaultReadParams): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export const sushContract = contract({
  get: (params: AuthorizationDefaultReadParams) =>
    http.get(sushObjectPath(params), {
      responses: { 200: authDefault },
      headers: { Accept: contentType },
    }),
});

export type SushContract = typeof sushContract;
