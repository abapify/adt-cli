/**
 * SET/GET Parameter (PARA) read contract
 *
 * Endpoint: /sap/bc/adt/setgetparameters/parar/{name}
 * SAP object names are lowercase in the URI and namespace-containing names
 * are URI-encoded as complete path segments.
 */

import { contract, http } from '../../base';
import { setgetparameters, type InferTypedSchema } from '../../schemas';

export type SetGetParameterResponse = InferTypedSchema<typeof setgetparameters>;

const contentType = 'application/vnd.sap.adt.setgetparameters.v1+xml';
const objectName = (name: string) => encodeURIComponent(name.toLowerCase());

export const setgetparametersContract = contract({
  get: (name: string) =>
    http.get(`/sap/bc/adt/setgetparameters/parar/${objectName(name)}`, {
      responses: { 200: setgetparameters },
      headers: { Accept: contentType },
    }),
});

export type SetgetparametersContract = typeof setgetparametersContract;
