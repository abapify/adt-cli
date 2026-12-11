/**
 * Data element metadata loader backed by the canonical ADT wrapper schema.
 */

import {
  dataelementsContract,
  type DataElementResponse,
} from '@abapify/adt-contracts';
import { assertValidDataElementBooleanElements } from '../../../../../../lib/ddic-boolean-validation';

export type DataElementMetadata = Extract<
  DataElementResponse,
  { wbobj: unknown }
>['wbobj'];

export function loadDataElement(xml: string): DataElementMetadata {
  assertValidDataElementBooleanElements(xml);
  const parsed = dataelementsContract.bodySchema.parse(xml);
  if (!('wbobj' in parsed)) {
    throw new Error('Data element response does not contain wbobj');
  }
  if (
    typeof parsed.wbobj.name !== 'string' ||
    parsed.wbobj.name.trim().length === 0
  ) {
    throw new Error('Data element response does not contain a name');
  }
  return parsed.wbobj;
}
