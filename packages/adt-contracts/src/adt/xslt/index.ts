/**
 * XSLT/Simple Transformation contracts.
 *
 * Structure mirrors the evidenced URL tree:
 * - /sap/bc/adt/xslt/transformations → xslt.transformations
 */

export {
  transformationsContract,
  transformationObjectPath,
  transformationSchema,
  TRANSFORMATIONS_COLLECTION,
  type TransformationsContract,
  type TransformationResponse,
} from './transformations';

import { transformationsContract } from './transformations';

export interface XsltContract {
  transformations: typeof transformationsContract;
}

export const xsltContract: XsltContract = {
  transformations: transformationsContract,
};
