/**
 * XSLT/Simple Transformation read-only metadata contract.
 *
 * Endpoint and media-type evidence: the repository discovery fixture advertises
 * `/sap/bc/adt/xslt/transformations` with
 * `application/vnd.sap.adt.transformations+xml`; public open-source ADT client
 * implementation, probe metadata, and test evidence use the same object path
 * and Accept value for metadata GETs. This contract intentionally exposes no
 * write lifecycle operations.
 */

import { contract, http } from '../../base';
import {
  transformation as transformationSchema,
  type InferTypedSchema,
} from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

export type TransformationResponse = InferTypedSchema<
  typeof transformationSchema
>;

export { transformation as transformationSchema } from '../../schemas';

export const TRANSFORMATIONS_COLLECTION =
  '/sap/bc/adt/xslt/transformations' as const;
const contentType = 'application/vnd.sap.adt.transformations+xml';

export function transformationObjectPath(name: string): string {
  return appendObjectNamePathSegment(TRANSFORMATIONS_COLLECTION, name);
}

export const transformationsContract = contract({
  get: (name: string) =>
    http.get(transformationObjectPath(name), {
      responses: { 200: transformationSchema },
      headers: { Accept: contentType },
    }),
});

export type TransformationsContract = typeof transformationsContract;
