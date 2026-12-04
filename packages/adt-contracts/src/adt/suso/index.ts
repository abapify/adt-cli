/**
 * Authorization object (SUSO) read contract.
 *
 * The official Eclipse SUSO plugin does not publish a static
 * `adtResourceUriPath`. Callers must supply the collection href resolved and
 * validated from ADT discovery; this contract deliberately contains no guessed
 * collection or `/wbobj` route.
 */

import { contract, http } from '../../base';
import { authObject, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

export type AuthorizationObjectResponse = InferTypedSchema<typeof authObject>;
export type AuthorizationObjectPayload = Extract<
  AuthorizationObjectResponse,
  { suso: unknown }
>['suso'];

export interface AuthorizationObjectReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP object name; lowercased and encoded as exactly one path segment. */
  name: string;
}

/** Bytecode evidence in com.sap.adt.iam.suso_3.62.1.jar. */
const contentType = 'application/vnd.sap.adt.suso1+xml';

/** Build the object path from a validated collection and one object segment. */
export function susoObjectPath(params: AuthorizationObjectReadParams): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export const susoContract = contract({
  get: (params: AuthorizationObjectReadParams) =>
    http.get(susoObjectPath(params), {
      responses: { 200: authObject },
      headers: { Accept: contentType },
    }),
});

export type SusoContract = typeof susoContract;
